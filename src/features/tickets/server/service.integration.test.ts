import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { createTicket, getTicket, getTicketStats, listTickets } = await import("@/features/tickets/server/service");
const { parseListQuery } = await import("@/features/tickets/server/query");

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ticket service (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "req" | "noMgrReq" | "lead" | "staff" | "outsider" | "admin" | "otherReq", User>;
  const asActor = (user: User, extra: Partial<PolicyUser> = {}): PolicyUser => ({ id: user.id, roles: user.roles, groupId: user.groupId, active: user.active, ...extra });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const it = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    const mgr = await make("mgr", ["APPROVER", "REQUESTER"]);
    const lead = await make("lead", ["LEAD", "RESOLVER", "REQUESTER"], { groupId: it.id });
    await db.group.update({ where: { id: it.id }, data: { leadId: lead.id } });
    u = {
      mgr, lead,
      req: await make("req", ["REQUESTER"], { managerId: mgr.id }),
      noMgrReq: await make("nomgr", ["REQUESTER"]),
      staff: await make("staff", ["RESOLVER"], { groupId: it.id }),
      outsider: await make("outsider", ["REQUESTER"]),
      admin: await make("admin", ["ADMIN", "REQUESTER"]),
      otherReq: await make("otherreq", ["REQUESTER"], { managerId: mgr.id }),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const body = (extra: Record<string, unknown> = {}) => ({
    categoryKey: "hardware", subCategoryKey: "laptop", title: "Laptop keeps freezing", description: "It freezes with AI tools.",
    extra: { itemName: "MacBook Pro", justification: "Runs AI tools smoothly" }, ...extra,
  });
  const create = (actor: User, b: Record<string, unknown> = body(), options: { idempotencyKey?: string | null; now?: Date } = {}) => createTicket(db, asActor(actor), b, options);
  const fails = async (promise: Promise<unknown>): Promise<AppError> => {
    try {
      await promise;
    } catch (e) {
      return e as AppError;
    }
    throw new Error("expected a rejection");
  };
  const audit = (code: string) => db.auditEvent.findMany({ where: { ticket: { code } }, orderBy: { seq: "asc" } });
  const row = (code: string) => db.ticket.findUniqueOrThrow({ where: { code } });
  const nothingWritten = async () => {
    expect(await db.ticket.count()).toBe(0);
    expect(await db.auditEvent.count()).toBe(0);
  };

  describe("createTicket", () => {
    it("a request that needs approval waits for the manager, with the group and the extra fields stored", async () => {
      const { ticket, created } = await create(u.req);
      expect(created).toBe(true);
      expect(ticket).toMatchObject({
        code: "TN-000001", status: "WAITING_FOR_APPROVAL", priority: "MEDIUM", version: 1, title: "Laptop keeps freezing",
        category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
        requester: { name: "req" }, approver: { name: "mgr" }, assignee: null, group: { name: "IT Help Desk" },
        extra: { itemName: "MacBook Pro", justification: "Runs AI tools smoothly", urgency: "standard" }, resolvedAt: null,
      });
      const stored = await row(ticket.code);
      expect(stored).toMatchObject({ requesterId: u.req.id, approverId: u.mgr.id, routedAt: null, assigneeId: null });
    });

    it("writes the CREATED line of the history in the same step, by the requester, saying who the approver is", async () => {
      const { ticket } = await create(u.req);
      const events = await audit(ticket.code);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: "CREATED", fromStatus: null, toStatus: "WAITING_FOR_APPROVAL", actorId: u.req.id, diff: { approverSource: "manager" } });
    });

    it("a request that needs no approval goes straight to its group, routed now", async () => {
      const now = new Date("2026-12-28T10:00:00.000Z");
      const { ticket } = await create(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", title: "WiFi drops", description: "Every hour." }, { now });
      expect(ticket).toMatchObject({ status: "PENDING_ASSIGNMENT", approver: null, group: { name: "IT Help Desk" }, extra: {} });
      const stored = await row(ticket.code);
      expect(stored.routedAt).toEqual(now);
      expect(stored.stepEnteredAt).toEqual(now);
      expect(stored.approverId).toBeNull();
      const [event] = await audit(ticket.code);
      expect(event).toMatchObject({ type: "CREATED", toStatus: "PENDING_ASSIGNMENT", diff: null });
      expect(event.createdAt).toEqual(now);
    });

    it("Other goes to HR, and needs no sub-category", async () => {
      const { ticket } = await create(u.req, { categoryKey: "other", title: "Something else", description: "Details" });
      expect(ticket).toMatchObject({ category: { key: "other" }, subCategory: null, group: { name: "HR" }, status: "PENDING_ASSIGNMENT" });
    });

    it("gives the ticket the group of the request type, even when the requester belongs to another group", async () => {
      // The lead of the IT Help Desk raises an "Other" request. Other is worked by HR, so the ticket belongs to HR.
      const { ticket } = await create(u.lead, { categoryKey: "other", title: "Something else", description: "Details" });
      expect(ticket.group).toEqual({ name: "HR" });
      expect((await row(ticket.code)).groupId).toBe((await db.group.findUniqueOrThrow({ where: { name: "HR" } })).id);
    });

    it("takes the priority the requester chooses", async () => {
      expect((await create(u.req, body({ priority: "CRITICAL" }))).ticket.priority).toBe("CRITICAL");
    });

    it("trims the text and applies the select default", async () => {
      const { ticket } = await create(u.req, body({ title: "  Padded title  ", extra: { justification: "  because  " } }));
      expect(ticket).toMatchObject({ title: "Padded title", extra: { justification: "because", urgency: "standard" } });
    });

    describe("who approves", () => {
      it("falls back to the group lead when the requester has no manager, and says so in the history", async () => {
        const { ticket } = await create(u.noMgrReq);
        expect(ticket.approver).toEqual({ name: "lead" });
        expect((await row(ticket.code)).approverId).toBe(u.lead.id);
        expect((await audit(ticket.code))[0].diff).toEqual({ approverSource: "group_lead" });
      });

      it.each([
        ["the manager is inactive", (m: User) => db.user.update({ where: { id: m.id }, data: { active: false } })],
        ["the manager has no approver role", (m: User) => db.user.update({ where: { id: m.id }, data: { roles: ["REQUESTER"] } })],
      ])("falls back to the lead when %s", async (_name, change) => {
        await change(u.mgr);
        const { ticket } = await create(u.req);
        expect(ticket.approver).toEqual({ name: "lead" });
      });

      it("prefers the manager when both could approve", async () => {
        expect((await create(u.req)).ticket.approver).toEqual({ name: "mgr" });
      });

      it("refuses (409 NO_APPROVER) and writes nothing when nobody can approve, with no gap in the ticket numbers", async () => {
        await db.group.update({ where: { name: "IT Help Desk" }, data: { leadId: null } });
        const error = await fails(create(u.noMgrReq));
        expect(error).toMatchObject({ code: "NO_APPROVER", status: 409 });
        await nothingWritten();
        await db.group.update({ where: { name: "IT Help Desk" }, data: { leadId: u.lead.id } });
        expect((await create(u.req)).ticket.code).toBe("TN-000001"); // the refusal did not use a number
      });

      it("refuses when the requester is the only possible approver (a lead with no manager raises a hardware request)", async () => {
        expect(await fails(create(u.lead))).toMatchObject({ code: "NO_APPROVER" });
        await nothingWritten();
      });

      it("a lead who has a manager is approved by that manager", async () => {
        await db.user.update({ where: { id: u.lead.id }, data: { managerId: u.mgr.id } });
        expect((await create(u.lead)).ticket.approver).toEqual({ name: "mgr" });
      });

      it("needs no approver at all for a category without approval, even when nobody could approve", async () => {
        await db.group.update({ where: { name: "IT Help Desk" }, data: { leadId: null } });
        await expect(create(u.noMgrReq, { categoryKey: "vpn", subCategoryKey: "wifi", title: "t", description: "d" })).resolves.toMatchObject({ created: true });
      });
    });

    describe("refuses bad input and writes nothing", () => {
      it("reports all the problems at once", async () => {
        const error = await fails(create(u.req, { categoryKey: "hardware", subCategoryKey: "wifi", title: "", description: 5, priority: "x", extra: {} }));
        expect(error).toMatchObject({ code: "VALIDATION", status: 400 });
        expect(Object.keys(error.fields!).sort()).toEqual(["description", "extra.justification", "priority", "subCategoryKey", "title"]);
        await nothingWritten();
      });

      it.each([["a category that is switched off"], ["a category that does not exist"]])("refuses %s", async (which) => {
        if (which.includes("off")) await db.category.update({ where: { key: "vpn" }, data: { active: false } });
        const error = await fails(create(u.req, { categoryKey: which.includes("off") ? "vpn" : "nope", subCategoryKey: "wifi", title: "t", description: "d" }));
        expect(error.fields).toEqual({ categoryKey: ["is not a request type"] });
        await nothingWritten();
      });

      it("does not accept a sub-category that is switched off", async () => {
        await db.subCategory.updateMany({ where: { key: "laptop", category: { key: "hardware" } }, data: { active: false } });
        expect((await fails(create(u.req))).fields).toEqual({ subCategoryKey: ["is not a sub-category of this request type"] });
      });

      it("cannot set what only the server decides", async () => {
        const error = await fails(create(u.req, body({ status: "DONE", approverId: u.mgr.id, groupId: "x", code: "TN-000999", version: 99, requesterId: u.admin.id })));
        expect(Object.keys(error.fields!).sort()).toEqual(["approverId", "code", "groupId", "requesterId", "status", "version"]);
        await nothingWritten();
      });

      it("answers 503 for a request type whose stored field schema is damaged, and still serves the others", async () => {
        await db.category.update({ where: { key: "hardware" }, data: { fieldSchema: [{ key: "Bad Key" }] } });
        expect(await fails(create(u.req))).toMatchObject({ code: "UNAVAILABLE", status: 503 });
        await nothingWritten();
        await expect(create(u.req, { categoryKey: "other", title: "t", description: "d" })).resolves.toMatchObject({ created: true });
      });
    });

    describe("who may create", () => {
      it("needs the REQUESTER role", async () => {
        expect(await fails(createTicket(db, { id: u.staff.id, roles: ["RESOLVER"], groupId: null }, body()))).toMatchObject({ code: "FORBIDDEN" });
        await nothingWritten();
      });

      it("refuses an inactive user", async () => {
        expect(await fails(createTicket(db, asActor(u.req, { active: false }), body()))).toMatchObject({ code: "FORBIDDEN" });
      });
    });

    it("writes the ticket and its history together: if the history cannot be written, there is no ticket", async () => {
      await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" ADD CONSTRAINT "zz_no_created" CHECK (type <> 'CREATED')`);
      try {
        await expect(create(u.req)).rejects.toThrow();
      } finally {
        await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" DROP CONSTRAINT "zz_no_created"`);
      }
      await nothingWritten();
      await expect(create(u.req)).resolves.toMatchObject({ created: true }); // and it works once the obstacle is gone
    });

    it("numbers the tickets TN-000001, TN-000002, ... without gaps for refused requests", async () => {
      await fails(create(u.req, { categoryKey: "nope" }));
      expect((await create(u.req)).ticket.code).toBe("TN-000001");
      expect((await create(u.req)).ticket.code).toBe("TN-000002");
    });
  });

  describe("idempotency", () => {
    it("a repeated request with the same key returns the same ticket and creates nothing new", async () => {
      const first = await create(u.req, body(), { idempotencyKey: "form-1" });
      const second = await create(u.req, body(), { idempotencyKey: "form-1" });
      expect([first.created, second.created]).toEqual([true, false]);
      expect(second.ticket).toEqual(first.ticket);
      expect(await db.ticket.count()).toBe(1);
      expect(await db.auditEvent.count()).toBe(1);
    });

    it("does not use up a ticket number for a replay (the next new ticket has no gap)", async () => {
      await create(u.req, body(), { idempotencyKey: "k" });
      await create(u.req, body(), { idempotencyKey: "k" });
      await create(u.req, body(), { idempotencyKey: "k" });
      expect((await create(u.req, body(), { idempotencyKey: "k2" })).ticket.code).toBe("TN-000002");
    });

    it("counts a request as the same when only spaces differ (the content is compared after checking)", async () => {
      await create(u.req, body(), { idempotencyKey: "k" });
      const again = await create(u.req, body({ title: "  Laptop keeps freezing  ", extra: { itemName: "MacBook Pro", justification: "  Runs AI tools smoothly ", urgency: "standard" } }), { idempotencyKey: "k" });
      expect(again.created).toBe(false);
    });

    it.each([
      ["another title", { title: "A different title" }],
      ["another description", { description: "Another text" }],
      ["another priority", { priority: "HIGH" }],
      ["another category", { categoryKey: "vpn", subCategoryKey: "wifi", extra: {} }],
      ["another sub-category", { subCategoryKey: "monitor" }],
      ["other extra fields", { extra: { justification: "Something else" } }],
    ])("refuses the same key with %s (409 IDEMPOTENCY_CONFLICT) and keeps the first ticket", async (_name, change) => {
      const first = await create(u.req, body(), { idempotencyKey: "k" });
      const error = await fails(create(u.req, body(change), { idempotencyKey: "k" }));
      expect(error).toMatchObject({ code: "IDEMPOTENCY_CONFLICT", status: 409 });
      expect(await db.ticket.count()).toBe(1);
      expect((await row(first.ticket.code)).title).toBe("Laptop keeps freezing");
    });

    it("returns the original ticket even after the request type or the manager changed", async () => {
      const first = await create(u.req, body(), { idempotencyKey: "k" });
      await db.category.update({ where: { key: "hardware" }, data: { needsApproval: false } });
      await db.user.update({ where: { id: u.req.id }, data: { managerId: null } });
      const again = await create(u.req, body(), { idempotencyKey: "k" });
      expect(again).toMatchObject({ created: false, ticket: { code: first.ticket.code, status: "WAITING_FOR_APPROVAL" } });
    });

    it("two people can use the same key without meeting each other", async () => {
      const a = await create(u.req, body(), { idempotencyKey: "same" });
      const b = await create(u.otherReq, body(), { idempotencyKey: "same" });
      expect([a.created, b.created]).toEqual([true, true]);
      expect(a.ticket.code).not.toBe(b.ticket.code);
    });

    it("different keys make different tickets, and no key means no protection", async () => {
      await create(u.req, body(), { idempotencyKey: "one" });
      await create(u.req, body(), { idempotencyKey: "two" });
      await create(u.req, body());
      await create(u.req, body());
      expect(await db.ticket.count()).toBe(4);
    });

    it("refuses a key in the wrong form, and does not store a key for a request that was refused", async () => {
      expect(await fails(create(u.req, body(), { idempotencyKey: "has space" }))).toMatchObject({ code: "VALIDATION", fields: { "Idempotency-Key": expect.any(Array) } });
      await fails(create(u.req, { categoryKey: "nope" }, { idempotencyKey: "reuse-me" }));
      await expect(create(u.req, body(), { idempotencyKey: "reuse-me" })).resolves.toMatchObject({ created: true });
    });

    it("six connections sending the same request at once create exactly one ticket, and all get it back", async () => {
      const clients = Array.from({ length: 6 }, () => createDb(url));
      try {
        const results = await Promise.all(clients.map((c) => createTicket(c, asActor(u.req), body(), { idempotencyKey: "race-1" })));
        expect(new Set(results.map((r) => r.ticket.code)).size).toBe(1);
        expect(results.filter((r) => r.created)).toHaveLength(1);
        expect(await db.ticket.count()).toBe(1);
        expect(await db.auditEvent.count()).toBe(1);
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });

    it("six connections sending DIFFERENT requests with one key: one wins, the rest are conflicts", async () => {
      const clients = Array.from({ length: 6 }, () => createDb(url));
      try {
        const results = await Promise.allSettled(clients.map((c, i) => createTicket(c, asActor(u.req), body({ title: `Title ${i}` }), { idempotencyKey: "race-2" })));
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        for (const r of results.filter((x): x is PromiseRejectedResult => x.status === "rejected")) expect((r.reason as AppError).code).toBe("IDEMPOTENCY_CONFLICT");
        expect(await db.ticket.count()).toBe(1);
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });
  });

  describe("getTicket", () => {
    it("shows a ticket to its requester", async () => {
      const { ticket } = await create(u.req);
      expect(await getTicket(db, asActor(u.req), ticket.code)).toEqual(ticket);
    });

    it("shows it to the approver and to an admin, but not to a stranger", async () => {
      const { ticket } = await create(u.req);
      await expect(getTicket(db, asActor(u.mgr), ticket.code)).resolves.toMatchObject({ code: ticket.code });
      await expect(getTicket(db, asActor(u.admin), ticket.code)).resolves.toMatchObject({ code: ticket.code });
      expect(await fails(getTicket(db, asActor(u.outsider), ticket.code))).toMatchObject({ code: "NOT_FOUND", status: 404 });
      expect(await fails(getTicket(db, asActor(u.otherReq), ticket.code))).toMatchObject({ code: "NOT_FOUND" });
    });

    it("hides a ticket from the group's staff until it is routed, then shows it", async () => {
      const { ticket } = await create(u.req);
      expect(await fails(getTicket(db, asActor(u.staff), ticket.code))).toMatchObject({ code: "NOT_FOUND" });
      await db.ticket.update({ where: { code: ticket.code }, data: { status: "PENDING_ASSIGNMENT", routedAt: new Date() } });
      await expect(getTicket(db, asActor(u.staff), ticket.code)).resolves.toMatchObject({ code: ticket.code });
    });

    it("gives the same 404 for a ticket that does not exist and one that is hidden", async () => {
      const { ticket } = await create(u.req);
      const hidden = await fails(getTicket(db, asActor(u.outsider), ticket.code));
      const missing = await fails(getTicket(db, asActor(u.outsider), "TN-999999"));
      expect([hidden.code, hidden.message, hidden.status]).toEqual([missing.code, missing.message, missing.status]);
    });

    it.each([["../etc/passwd"], ["tn-000001"], ["TN-1"], ["TN-00000A"], [""], ["TN-000001 "], ["TN-000001'; --"]])("answers 404 for the malformed code %j without asking the database", async (code) => {
      expect(await fails(getTicket(db, asActor(u.req), code))).toMatchObject({ code: "NOT_FOUND" });
    });

    it("never shows ids or e-mail addresses", async () => {
      const { ticket } = await create(u.req);
      const text = JSON.stringify(await getTicket(db, asActor(u.req), ticket.code));
      for (const secret of [u.req.id, u.mgr.id, u.req.email, u.mgr.email]) expect(text).not.toContain(secret);
    });
  });

  describe("listTickets", () => {
    const makeTickets = async (n: number, extra: Record<string, unknown> = {}) => {
      const hw = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
      for (let i = 0; i < n; i++) {
        await db.ticket.create({
          data: { title: `Ticket ${i}`, description: "d", status: "WAITING_FOR_APPROVAL", requesterId: u.req.id, approverId: u.mgr.id, groupId: hw.groupId, categoryId: hw.id, createdAt: new Date(Date.UTC(2026, 11, 1, 10, i)), ...extra },
        });
      }
    };
    const list = (actor: User, qs = "") => listTickets(db, asActor(actor), parseListQuery(new URLSearchParams(qs)));

    it("is empty at the start", async () => {
      expect(await list(u.req)).toEqual({ tickets: [], nextCursor: null, total: 0 });
    });

    it("shows only my own tickets, newest first, as short lines", async () => {
      await makeTickets(3);
      await create(u.otherReq);
      const { tickets, nextCursor } = await list(u.req);
      expect(tickets.map((t) => t.title)).toEqual(["Ticket 2", "Ticket 1", "Ticket 0"]);
      expect(nextCursor).toBeNull();
      expect(Object.keys(tickets[0]).sort()).toEqual(["approver", "assignee", "category", "code", "createdAt", "group", "priority", "status", "stepEnteredAt", "subCategory", "title", "updatedAt"]);
    });

    it("pages with a cursor: every ticket exactly once, in order, and no cursor after the last page", async () => {
      await makeTickets(7);
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<typeof list>> = await list(u.req, `limit=3${cursor ? `&cursor=${cursor}` : ""}`);
        seen.push(...page.tickets.map((t) => t.title));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(pages).toBe(3);
      expect(seen).toEqual(["Ticket 6", "Ticket 5", "Ticket 4", "Ticket 3", "Ticket 2", "Ticket 1", "Ticket 0"]);
    });

    it("gives no next cursor when the last page is exactly full", async () => {
      await makeTickets(6);
      const first = await list(u.req, "limit=3");
      const second = await list(u.req, `limit=3&cursor=${first.nextCursor}`);
      expect(second.tickets).toHaveLength(3);
      expect(second.nextCursor).toBeNull();
    });

    it("pages through tickets with the SAME creation time without losing or repeating any", async () => {
      await makeTickets(6, { createdAt: new Date(Date.UTC(2026, 11, 1, 10, 0)) });
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let i = 0; i < 10; i++) {
        const page: Awaited<ReturnType<typeof list>> = await list(u.req, `limit=2${cursor ? `&cursor=${cursor}` : ""}`);
        seen.push(...page.tickets.map((t) => t.code));
        cursor = page.nextCursor;
        if (!cursor) break;
      }
      expect(seen).toHaveLength(6);
      expect(new Set(seen).size).toBe(6);
    });

    it("keeps working when a ticket is added between two pages (new tickets do not shift the pages)", async () => {
      await makeTickets(4);
      const first = await list(u.req, "limit=2");
      await create(u.req); // newest, created now
      const second = await list(u.req, `limit=2&cursor=${first.nextCursor}`);
      expect(second.tickets.map((t) => t.title)).toEqual(["Ticket 1", "Ticket 0"]);
    });

    it("filters by status, category and priority, and by all of them together", async () => {
      await makeTickets(2);
      await create(u.req, body({ priority: "HIGH" }));
      await create(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", title: "WiFi", description: "d", priority: "LOW" });
      expect((await list(u.req, "status=PENDING_ASSIGNMENT")).tickets.map((t) => t.title)).toEqual(["WiFi"]);
      expect((await list(u.req, "category=vpn")).tickets.map((t) => t.title)).toEqual(["WiFi"]);
      expect((await list(u.req, "priority=HIGH")).tickets).toHaveLength(1);
      expect((await list(u.req, "category=hardware&status=WAITING_FOR_APPROVAL")).tickets).toHaveLength(3);
      expect((await list(u.req, "category=hardware&priority=LOW")).tickets).toEqual([]);
    });

    it("a filter for a request type that does not exist is just an empty list", async () => {
      await makeTickets(1);
      expect(await list(u.req, "category=nope")).toEqual({ tickets: [], nextCursor: null, total: 0 });
    });

    it("a cursor taken from someone else's list shows nothing of theirs", async () => {
      await makeTickets(3);
      await create(u.otherReq);
      await create(u.otherReq);
      const theirs = await list(u.otherReq, "limit=1");
      const mine = await list(u.req, `cursor=${theirs.nextCursor}`);
      expect(mine.tickets.every((t) => t.title.startsWith("Ticket "))).toBe(true);
    });

    it("shows the group, the approver and the assignee by name on each line", async () => {
      const { ticket } = await create(u.req);
      await db.ticket.update({ where: { code: ticket.code }, data: { assigneeId: u.staff.id } });
      const line = (await list(u.req)).tickets[0];
      expect(line).toMatchObject({ group: { name: "IT Help Desk" }, approver: { name: "mgr" }, assignee: { name: "staff" } });
      expect(JSON.stringify(line)).not.toMatch(/@x\.test|-[0-9a-f]{4}-/); // no e-mail, no id
    });

    describe("total", () => {
      it("is the number of all my matching tickets, not only of this page", async () => {
        await makeTickets(7);
        await create(u.otherReq);
        const first = await list(u.req, "limit=3");
        expect([first.tickets.length, first.total]).toEqual([3, 7]);
        const last = await list(u.req, `limit=3&cursor=${(await list(u.req, `limit=3&cursor=${first.nextCursor}`)).nextCursor}`);
        expect([last.tickets.length, last.total]).toEqual([1, 7]); // the cursor does not change the total
      });

      it("follows the filters and the search", async () => {
        await makeTickets(3);
        await create(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", title: "WiFi drops", description: "d", priority: "HIGH" });
        expect((await list(u.req, "category=hardware")).total).toBe(3);
        expect((await list(u.req, "priority=HIGH")).total).toBe(1);
        expect((await list(u.req, "q=wifi")).total).toBe(1);
        expect((await list(u.req, "q=nothing-like-this")).total).toBe(0);
      });
    });

    describe("search", () => {
      const titles = async (qs: string) => (await list(u.req, qs)).tickets.map((t) => t.title).sort();
      beforeEach(async () => {
        for (const title of ["Laptop keeps freezing", "Office WiFi is slow", "Need 100% uptime", "Under_score case", "Monitor flickers"]) await create(u.req, body({ title }));
      });

      it("finds part of a title, in any letter case", async () => {
        expect(await titles("q=laptop")).toEqual(["Laptop keeps freezing"]);
        expect(await titles("q=WIFI")).toEqual(["Office WiFi is slow"]);
        expect(await titles("q=keeps%20free")).toEqual(["Laptop keeps freezing"]);
        expect(await titles("q=e")).toHaveLength(5); // "e" is in all five titles
      });

      it("finds a ticket by its number, whole or in part", async () => {
        const all = (await list(u.req)).tickets;
        const target = all.find((t) => t.title === "Monitor flickers")!;
        expect(await titles(`q=${target.code}`)).toEqual(["Monitor flickers"]);
        expect(await titles(`q=${target.code.toLowerCase()}`)).toEqual(["Monitor flickers"]);
        expect(await titles(`q=${target.code.slice(-3)}`)).toContain("Monitor flickers");
      });

      it("treats % and _ as plain characters, not as database wildcards", async () => {
        expect(await titles(`q=${encodeURIComponent("100%")}`)).toEqual(["Need 100% uptime"]);
        expect(await titles(`q=${encodeURIComponent("%")}`)).toEqual(["Need 100% uptime"]);
        expect(await titles(`q=${encodeURIComponent("_")}`)).toEqual(["Under_score case"]);
        expect(await titles(`q=${encodeURIComponent("L_ptop")}`)).toEqual([]);
        expect(await titles(`q=${encodeURIComponent("\\")}`)).toEqual([]);
      });

      it("does not break on quotes and other odd text (it is a value, never part of a command)", async () => {
        for (const text of ["'; drop table \"Ticket\"; --", "\" OR 1=1", "{{x}}", "<script>"]) expect(await titles(`q=${encodeURIComponent(text)}`), text).toEqual([]);
        expect(await db.ticket.count()).toBe(5);
      });

      it("never shows someone else's tickets", async () => {
        await create(u.otherReq, body({ title: "Laptop of someone else" }));
        expect(await titles("q=laptop")).toEqual(["Laptop keeps freezing"]);
      });

      it("works together with filters and with paging", async () => {
        await create(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", title: "WiFi in the hall", description: "d" });
        expect(await titles("q=wifi&category=vpn")).toEqual(["WiFi in the hall"]);
        expect(await titles("q=wifi&category=hardware")).toEqual(["Office WiFi is slow"]);
        const first = await list(u.req, "q=wifi&limit=1");
        expect([first.tickets.length, first.total, first.nextCursor === null]).toEqual([1, 2, false]);
        const second = await list(u.req, `q=wifi&limit=1&cursor=${first.nextCursor}`);
        expect([second.tickets.length, second.nextCursor]).toEqual([1, null]);
        expect(new Set([first.tickets[0].code, second.tickets[0].code]).size).toBe(2);
      });
    });

    it("needs the REQUESTER role", async () => {
      expect(await fails(listTickets(db, { id: u.staff.id, roles: ["RESOLVER"], groupId: null }, parseListQuery(new URLSearchParams())))).toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("getTicketStats (the three cards)", () => {
    const stats = (actor: User) => getTicketStats(db, asActor(actor));
    const put = async (requester: User, status: string, n = 1) => {
      const hw = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
      for (let i = 0; i < n; i++) await db.ticket.create({ data: { title: "t", description: "d", status: status as never, requesterId: requester.id, groupId: hw.groupId, categoryId: hw.id } });
    };

    it("is zero for a person with no tickets", async () => {
      expect(await stats(u.req)).toEqual({ waitingForApproval: 0, beingWorked: 0, resolved: 0 });
    });

    it("counts my tickets by card, and leaves out the statuses that no card shows", async () => {
      await put(u.req, "WAITING_FOR_APPROVAL", 2);
      await put(u.req, "PENDING_ASSIGNMENT", 3);
      await put(u.req, "ASSIGNED");
      await put(u.req, "BEING_WORKED_ON", 2);
      await put(u.req, "RESOLVED");
      await put(u.req, "DONE", 4);
      for (const hidden of ["NEEDS_CHANGES", "WITHDRAWN", "REJECTED"]) await put(u.req, hidden, 9);
      expect(await stats(u.req)).toEqual({ waitingForApproval: 2, beingWorked: 6, resolved: 5 });
    });

    it("never counts the tickets of other people", async () => {
      await put(u.req, "WAITING_FOR_APPROVAL");
      await put(u.otherReq, "WAITING_FOR_APPROVAL", 5);
      await put(u.otherReq, "DONE", 5);
      expect(await stats(u.req)).toEqual({ waitingForApproval: 1, beingWorked: 0, resolved: 0 });
    });

    it("needs the REQUESTER role", async () => {
      expect(await fails(getTicketStats(db, { id: u.staff.id, roles: ["RESOLVER"], groupId: null }))).toMatchObject({ code: "FORBIDDEN" });
    });
  });
});
