import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { decide, listApprovals } = await import("@/features/approvals/server/service");
const { createTicket, getTicket } = await import("@/features/tickets/server/service");
const { applyTransition } = await import("@/features/tickets/server/workflow/apply");
const { parseInboxQuery } = await import("@/features/tickets/server/query");

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("approvals (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "mgr2" | "req" | "req2" | "noMgr" | "lead" | "staff" | "outsider" | "admin", User>;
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
    const mgr2 = await make("mgr2", ["APPROVER", "REQUESTER"]);
    const lead = await make("lead", ["LEAD", "RESOLVER", "REQUESTER"], { groupId: it.id });
    await db.group.update({ where: { id: it.id }, data: { leadId: lead.id } });
    u = {
      mgr, mgr2, lead,
      req: await make("req", ["REQUESTER"], { managerId: mgr.id }),
      req2: await make("req2", ["REQUESTER"], { managerId: mgr.id }),
      noMgr: await make("nomgr", ["REQUESTER"]),
      staff: await make("staff", ["RESOLVER"], { groupId: it.id }),
      outsider: await make("outsider", ["REQUESTER"]),
      admin: await make("admin", ["ADMIN", "REQUESTER"]),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const hardware = (extra: Record<string, unknown> = {}) => ({
    categoryKey: "hardware", subCategoryKey: "laptop", title: "Laptop keeps freezing", description: "It freezes.", extra: { justification: "Needs more RAM" }, ...extra,
  });
  const raise = async (requester: User, body: Record<string, unknown> = hardware()) => (await createTicket(db, asActor(requester), body)).ticket;
  const fails = async (promise: Promise<unknown>): Promise<AppError> => {
    try {
      await promise;
    } catch (e) {
      return e as AppError;
    }
    throw new Error("expected a rejection");
  };
  const row = (code: string) => db.ticket.findUniqueOrThrow({ where: { code } });
  const audit = (code: string) => db.auditEvent.findMany({ where: { ticket: { code } }, orderBy: { seq: "asc" } });

  describe("approve", () => {
    it("moves the ticket to its group, returns it as the API shows it, and writes the two history lines", async () => {
      const t = await raise(u.req);
      const result = await decide(db, asActor(u.mgr), t.code, "approve", {});
      expect(result).toMatchObject({ code: t.code, status: "PENDING_ASSIGNMENT", version: 2, approver: { name: "mgr" }, group: { name: "IT Help Desk" } });
      const stored = await row(t.code);
      expect(stored.routedAt).toBeInstanceOf(Date);
      expect((await audit(t.code)).map((e) => [e.type, e.toStatus, e.actorId])).toEqual([
        ["CREATED", "WAITING_FOR_APPROVAL", u.req.id], ["APPROVED", "APPROVED", u.mgr.id], ["ROUTED", "PENDING_ASSIGNMENT", u.mgr.id],
      ]);
    });

    it("returns the same ticket that getTicket shows afterwards", async () => {
      const t = await raise(u.req);
      expect(await decide(db, asActor(u.mgr), t.code, "approve", {})).toEqual(await getTicket(db, asActor(u.mgr), t.code));
    });

    it("makes the ticket visible to the group's staff (it is routed now), and it stays visible to the requester", async () => {
      const t = await raise(u.req);
      expect((await fails(getTicket(db, asActor(u.staff), t.code))).code).toBe("NOT_FOUND");
      await decide(db, asActor(u.mgr), t.code, "approve", {});
      await expect(getTicket(db, asActor(u.staff), t.code)).resolves.toMatchObject({ status: "PENDING_ASSIGNMENT" });
      await expect(getTicket(db, asActor(u.req), t.code)).resolves.toMatchObject({ status: "PENDING_ASSIGNMENT" });
    });

    it("the group lead can approve a request that was sent to them as the fallback approver", async () => {
      const t = await raise(u.noMgr);
      expect(t.approver).toEqual({ name: "lead" });
      await expect(decide(db, asActor(u.lead), t.code, "approve", {})).resolves.toMatchObject({ status: "PENDING_ASSIGNMENT" });
    });

    it("a delegate who acts for the approver can approve, and the history names the delegate", async () => {
      const t = await raise(u.req);
      const delegate = asActor(u.outsider, { actingForApproverIds: [u.mgr.id] });
      await decide(db, delegate, t.code, "approve", {});
      expect((await audit(t.code)).slice(1).map((e) => e.actorId)).toEqual([u.outsider.id, u.outsider.id]);
    });

    it("accepts the version the page showed", async () => {
      const t = await raise(u.req);
      await expect(decide(db, asActor(u.mgr), t.code, "approve", { expectedVersion: 1 })).resolves.toMatchObject({ version: 2 });
    });
  });

  describe("reject", () => {
    it("ends the ticket and keeps the trimmed reason in the history; the group's staff never see it", async () => {
      const t = await raise(u.req);
      const result = await decide(db, asActor(u.mgr), t.code, "reject", { reason: "  Budget is frozen  " });
      expect(result).toMatchObject({ status: "REJECTED", version: 2 });
      expect((await row(t.code)).routedAt).toBeNull();
      expect((await audit(t.code))[1]).toMatchObject({ type: "REJECTED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "REJECTED", diff: { reason: "Budget is frozen" } });
      expect((await fails(getTicket(db, asActor(u.staff), t.code))).code).toBe("NOT_FOUND");
    });

    it.each([[undefined], [""], ["   "], [5], [null]])("needs a reason (%j) and changes nothing without one", async (reason) => {
      const t = await raise(u.req);
      const error = await fails(decide(db, asActor(u.mgr), t.code, "reject", reason === undefined ? {} : { reason }));
      expect(error).toMatchObject({ code: "VALIDATION", status: 400 });
      expect(Object.keys(error.fields!)).toEqual(["reason"]);
      expect(await row(t.code)).toMatchObject({ status: "WAITING_FOR_APPROVAL", version: 1 });
      expect(await audit(t.code)).toHaveLength(1);
    });

    it("refuses a reason of 1001 characters", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.mgr), t.code, "reject", { reason: "x".repeat(1001) }))).fields).toEqual({ reason: ["must be at most 1000 characters"] });
    });
  });

  describe("request changes", () => {
    it("sends the ticket back to the requester with the reason, and the requester can resubmit it", async () => {
      const t = await raise(u.req);
      expect(await decide(db, asActor(u.mgr), t.code, "request_changes", { reason: "Add a cost centre" })).toMatchObject({ status: "NEEDS_CHANGES" });
      expect((await audit(t.code))[1]).toMatchObject({ type: "CHANGES_REQUESTED", diff: { reason: "Add a cost centre" } });
      await expect(applyTransition(db, t.code, { type: "resubmit" }, asActor(u.req))).resolves.toMatchObject({ status: "WAITING_FOR_APPROVAL" });
    });

    it("needs a reason", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.mgr), t.code, "request_changes", {}))).fields).toEqual({ reason: ["is required"] });
    });
  });

  describe("who may decide, and what each person is told", () => {
    it("the requester cannot approve their own request (403: they can see it, they may not do it)", async () => {
      const t = await raise(u.req);
      expect(await fails(decide(db, asActor(u.req), t.code, "approve", {}))).toMatchObject({ code: "FORBIDDEN", status: 403 });
      expect(await row(t.code)).toMatchObject({ status: "WAITING_FOR_APPROVAL", version: 1 });
    });

    it("an approver who is not the chosen approver gets 404 (they cannot see the ticket)", async () => {
      const t = await raise(u.req);
      expect(await fails(decide(db, asActor(u.mgr2), t.code, "approve", {}))).toMatchObject({ code: "NOT_FOUND", status: 404 });
    });

    it.each([["a stranger", () => u.outsider], ["the group's staff (not routed yet)", () => u.staff], ["the other requester", () => u.req2]])("%s gets 404 and changes nothing", async (_n, who) => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(who()), t.code, "approve", {}))).code).toBe("NOT_FOUND");
      expect(await row(t.code)).toMatchObject({ status: "WAITING_FOR_APPROVAL", version: 1 });
    });

    it("an admin can see the ticket but may not decide it (403)", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.admin), t.code, "reject", { reason: "no" }))).code).toBe("FORBIDDEN");
    });

    it("the lead of the group cannot even see a request that went to the manager (404)", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.lead), t.code, "approve", {}))).code).toBe("NOT_FOUND"); // not routed: the lead cannot even see it
    });

    it("an unknown or malformed code is 404", async () => {
      for (const code of ["TN-999999", "nope", "", "../x"]) expect((await fails(decide(db, asActor(u.mgr), code, "approve", {}))).code, code).toBe("NOT_FOUND");
    });

    it("does not ask the database about a code that cannot exist", async () => {
      const findUnique = vi.fn();
      const spy = { ticket: { findUnique } } as unknown as PrismaClient;
      for (const code of ["nope", "", "../x", "TN-1", "tn-000001", "TN-000001; drop table"]) expect((await fails(decide(spy, asActor(u.mgr), code, "approve", {}))).code, code).toBe("NOT_FOUND");
      expect(findUnique).not.toHaveBeenCalled();
    });

    it("the chosen approver loses the right when the approver role is removed", async () => {
      const t = await raise(u.req);
      await db.user.update({ where: { id: u.mgr.id }, data: { roles: ["REQUESTER"] } });
      const roles = (await db.user.findUniqueOrThrow({ where: { id: u.mgr.id } })).roles;
      expect((await fails(decide(db, { id: u.mgr.id, roles, groupId: null }, t.code, "approve", {}))).code).toBe("FORBIDDEN");
    });

    it("an inactive approver is told 404", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.mgr, { active: false }), t.code, "approve", {}))).code).toBe("NOT_FOUND");
    });
  });

  describe("state, version and input", () => {
    it("deciding twice is 409 INVALID_STATE, and adds no history", async () => {
      const t = await raise(u.req);
      await decide(db, asActor(u.mgr), t.code, "approve", {});
      expect(await fails(decide(db, asActor(u.mgr), t.code, "approve", {}))).toMatchObject({ code: "INVALID_STATE", status: 409 });
      expect(await fails(decide(db, asActor(u.mgr), t.code, "reject", { reason: "too late" }))).toMatchObject({ code: "INVALID_STATE" });
      expect(await audit(t.code)).toHaveLength(3);
    });

    it("a page that is out of date gets 409 VERSION_CONFLICT", async () => {
      const t = await raise(u.req);
      await db.ticket.update({ where: { code: t.code }, data: { title: "Edited meanwhile", version: 2 } });
      expect(await fails(decide(db, asActor(u.mgr), t.code, "approve", { expectedVersion: 1 }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
      expect((await row(t.code)).status).toBe("WAITING_FOR_APPROVAL");
    });

    it("refuses unknown fields before doing anything, and a reason on approve", async () => {
      const t = await raise(u.req);
      expect((await fails(decide(db, asActor(u.mgr), t.code, "approve", { status: "DONE" }))).fields).toEqual({ status: ["is not a field of this request"] });
      expect((await fails(decide(db, asActor(u.mgr), t.code, "approve", { reason: "fine" }))).fields).toEqual({ reason: ["is not a field of this request"] });
      expect((await fails(decide(db, asActor(u.mgr), t.code, "approve", { expectedVersion: 0 }))).code).toBe("VALIDATION");
      expect((await row(t.code)).version).toBe(1);
    });

    it("six connections approving at the same moment: one wins and the history has one pair", async () => {
      const t = await raise(u.req);
      const clients = Array.from({ length: 6 }, () => createDb(url));
      try {
        const results = await Promise.allSettled(clients.map((c) => decide(c, asActor(u.mgr), t.code, "approve", {})));
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        for (const r of results.filter((x): x is PromiseRejectedResult => x.status === "rejected")) expect(["INVALID_STATE", "VERSION_CONFLICT"]).toContain((r.reason as AppError).code);
        expect((await audit(t.code)).map((e) => e.type)).toEqual(["CREATED", "APPROVED", "ROUTED"]);
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });

    it("never shows ids or e-mail addresses in the result", async () => {
      const t = await raise(u.req);
      const text = JSON.stringify(await decide(db, asActor(u.mgr), t.code, "approve", {}));
      for (const secret of [u.req.id, u.mgr.id, u.req.email, u.mgr.email]) expect(text).not.toContain(secret);
    });
  });

  describe("the approver's inbox", () => {
    const inbox = (who: User | PolicyUser, qs = "") => listApprovals(db, "id" in who && "email" in who ? asActor(who as User) : (who as PolicyUser), parseInboxQuery(new URLSearchParams(qs)));
    const waitSince = (code: string, iso: string) => db.ticket.update({ where: { code }, data: { stepEnteredAt: new Date(iso) } });

    it("is empty at the start", async () => {
      expect(await inbox(u.mgr)).toEqual({ items: [], nextCursor: null });
    });

    it("shows only the requests waiting for MY approval, the one waiting longest first", async () => {
      const a = await raise(u.req, hardware({ title: "A" }));
      const b = await raise(u.req2, hardware({ title: "B" }));
      const c = await raise(u.req, hardware({ title: "C" }));
      await waitSince(a.code, "2026-12-20T10:00:00.000Z");
      await waitSince(b.code, "2026-12-18T10:00:00.000Z");
      await waitSince(c.code, "2026-12-22T10:00:00.000Z");
      const { items } = await inbox(u.mgr);
      expect(items.map((i) => i.title)).toEqual(["B", "A", "C"]);
      expect(items[0]).toMatchObject({ requester: { name: "req2" }, waitingSince: "2026-12-18T10:00:00.000Z", category: { key: "hardware" } });
      expect(Object.keys(items[0]).sort()).toEqual(["category", "code", "createdAt", "priority", "requester", "subCategory", "title", "waitingSince"]);
    });

    it("does not show someone else's requests, requests that need no approval, or my own requests", async () => {
      await raise(u.req); // mgr
      await raise(u.noMgr); // goes to the lead
      await raise(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", title: "WiFi", description: "d" }); // no approval
      expect((await inbox(u.mgr)).items).toHaveLength(1);
      expect((await inbox(u.mgr2)).items).toHaveLength(0);
      expect((await inbox(u.lead)).items.map((i) => i.requester.name)).toEqual(["nomgr"]);
    });

    it("drops a request once it is decided, and shows it again (with the new waiting time) after a resubmit", async () => {
      const a = await raise(u.req, hardware({ title: "A" }));
      const b = await raise(u.req, hardware({ title: "B" }));
      await decide(db, asActor(u.mgr), a.code, "request_changes", { reason: "More detail" });
      expect((await inbox(u.mgr)).items.map((i) => i.title)).toEqual(["B"]);
      await applyTransition(db, a.code, { type: "resubmit" }, asActor(u.req), { now: new Date(Date.now() + 60_000) });
      expect((await inbox(u.mgr)).items.map((i) => i.title)).toEqual(["B", "A"]); // A waits since the resubmit, not since it was created
      await decide(db, asActor(u.mgr), b.code, "approve", {});
      await decide(db, asActor(u.mgr), a.code, "reject", { reason: "No" });
      expect((await inbox(u.mgr)).items).toEqual([]);
    });

    it("a delegate sees the requests of the approver they act for, together with their own", async () => {
      await raise(u.req, hardware({ title: "for mgr" }));
      const delegate = asActor(u.mgr2, { actingForApproverIds: [u.mgr.id] });
      await db.user.update({ where: { id: u.req2.id }, data: { managerId: u.mgr2.id } });
      await raise(u.req2, hardware({ title: "for mgr2" }));
      expect((await inbox(delegate)).items.map((i) => i.title).sort()).toEqual(["for mgr", "for mgr2"]);
      expect((await inbox(u.mgr2)).items.map((i) => i.title)).toEqual(["for mgr2"]);
    });

    it("a person who is no longer an approver but acts for one sees only the requests of that approver, not their old ones", async () => {
      await raise(u.req, hardware({ title: "old, sent to mgr" }));
      await db.user.update({ where: { id: u.req2.id }, data: { managerId: u.mgr2.id } });
      await raise(u.req2, hardware({ title: "sent to mgr2" }));
      const demoted = asActor({ ...u.mgr, roles: ["REQUESTER"] }, { actingForApproverIds: [u.mgr2.id] });
      expect((await inbox(demoted)).items.map((i) => i.title)).toEqual(["sent to mgr2"]);
    });

    it("filters by request type and priority", async () => {
      await raise(u.req, hardware({ title: "Hardware high", priority: "HIGH" }));
      await raise(u.req, { categoryKey: "software", subCategoryKey: "new-license", title: "Software", description: "d", extra: { why: "needed" } });
      expect((await inbox(u.mgr, "category=software")).items.map((i) => i.title)).toEqual(["Software"]);
      expect((await inbox(u.mgr, "priority=HIGH")).items.map((i) => i.title)).toEqual(["Hardware high"]);
      expect((await inbox(u.mgr, "category=hardware&priority=LOW")).items).toEqual([]);
    });

    it("pages with a cursor, oldest first, without losing or repeating any, also when waiting times are equal", async () => {
      const codes: string[] = [];
      for (let i = 0; i < 7; i++) codes.push((await raise(u.req, hardware({ title: `T${i}` }))).code);
      for (const [i, code] of codes.entries()) await waitSince(code, i < 4 ? "2026-12-20T10:00:00.000Z" : `2026-12-2${i}T10:00:00.000Z`); // the first four are tied
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<typeof inbox>> = await inbox(u.mgr, `limit=3${cursor ? `&cursor=${cursor}` : ""}`);
        seen.push(...page.items.map((i) => i.code));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(pages).toBe(3);
      expect(new Set(seen).size).toBe(7);
      expect(seen.slice(4)).toEqual(codes.slice(4)); // the later waiting times come in order
    });

    it("is only for people who can approve: a resolver or an ordinary requester gets 403", async () => {
      expect((await fails(inbox(u.staff))).code).toBe("FORBIDDEN");
      expect((await fails(inbox(u.outsider))).code).toBe("FORBIDDEN");
    });
  });
});
