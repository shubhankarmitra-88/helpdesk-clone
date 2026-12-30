import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient, Ticket, TicketStatus, User } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { resetDb } from "@/shared/testing/reset-db";
import { applyTransition } from "@/features/tickets/server/workflow/apply";
import type { TransitionEvent } from "@/features/tickets/server/workflow/transitions";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("applyTransition (integration)", () => {
  let db: PrismaClient;
  let u: Record<"req" | "mgr" | "del" | "admin" | "staff" | "lead" | "staff2" | "hrStaff" | "outsider", User>;
  let group: { id: string };
  let category: { id: string };

  const asActor = (user: User, extra: Partial<PolicyUser> = {}): PolicyUser => ({ id: user.id, roles: user.roles, groupId: user.groupId, ...extra });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const it = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const hr = await db.group.findUniqueOrThrow({ where: { name: "HR" } });
    group = it;
    category = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
    const make = (email: string, roles: User["roles"], groupId: string | null = null) => db.user.create({ data: { email: `${email}@x.test`, name: email, roles, groupId } });
    u = {
      req: await make("req", ["REQUESTER"]),
      mgr: await make("mgr", ["APPROVER", "REQUESTER"]),
      del: await make("del", ["REQUESTER"]),
      admin: await make("admin", ["ADMIN", "REQUESTER"]),
      staff: await make("staff", ["RESOLVER"], it.id),
      lead: await make("lead", ["LEAD", "RESOLVER"], it.id),
      staff2: await make("staff2", ["RESOLVER"], it.id),
      hrStaff: await make("hrstaff", ["RESOLVER"], hr.id),
      outsider: await make("outsider", ["REQUESTER"]),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const newTicket = (status: TicketStatus = "WAITING_FOR_APPROVAL", extra: Record<string, unknown> = {}) =>
    db.ticket.create({
      data: {
        title: "Laptop keeps freezing", description: "It freezes with AI tools.", status,
        requesterId: u.req.id, approverId: u.mgr.id, groupId: group.id, categoryId: category.id,
        routedAt: ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON", "RESOLVED", "DONE"].includes(status) ? new Date() : null,
        ...extra,
      },
    });
  const audit = (ticketId: string) => db.auditEvent.findMany({ where: { ticketId }, orderBy: { seq: "asc" } });
  const reload = (id: string) => db.ticket.findUniqueOrThrow({ where: { id } });
  const act = (t: Ticket, event: TransitionEvent, actor: PolicyUser, options: { expectedVersion?: number; now?: Date } = {}) =>
    applyTransition(db, t.code, event, actor, options);
  const fails = async (promise: Promise<unknown>): Promise<AppError> => {
    try {
      await promise;
    } catch (e) {
      return e as AppError;
    }
    throw new Error("expected a rejection");
  };

  describe("approve", () => {
    it("moves the ticket, sets the dates, bumps the version, and writes the two history lines in order", async () => {
      const t = await newTicket();
      const now = new Date("2026-12-28T10:00:00.000Z");
      const result = await act(t, { type: "approve" }, asActor(u.mgr), { now });

      expect(result).toMatchObject({ id: t.id, code: t.code, status: "PENDING_ASSIGNMENT", version: 2 });
      expect(result.routedAt).toEqual(now);
      expect(result.stepEnteredAt).toEqual(now);
      expect(await reload(t.id)).toMatchObject({ status: "PENDING_ASSIGNMENT", version: 2, assigneeId: null });

      const events = await audit(t.id);
      expect(events.map((e) => [e.type, e.fromStatus, e.toStatus, e.actorId])).toEqual([
        ["APPROVED", "WAITING_FOR_APPROVAL", "APPROVED", u.mgr.id],
        ["ROUTED", "APPROVED", "PENDING_ASSIGNMENT", u.mgr.id],
      ]);
      expect(events[1].seq > events[0].seq).toBe(true); // a real order, never a tie
    });

    it("records who really acted when a delegate approves", async () => {
      const t = await newTicket();
      await act(t, { type: "approve" }, asActor(u.del, { actingForApproverIds: [u.mgr.id] }));
      expect((await audit(t.id)).map((e) => e.actorId)).toEqual([u.del.id, u.del.id]);
    });

    it("works by the approver chosen when the ticket was created, not by who the manager is today", async () => {
      const t = await newTicket();
      await db.user.update({ where: { id: u.req.id }, data: { managerId: u.admin.id } });
      await expect(act(t, { type: "approve" }, asActor(u.mgr))).resolves.toBeDefined();
    });
  });

  describe("the whole life of a ticket", () => {
    it("approve, assign, start, resolve, close: five changes, five versions, a full history", async () => {
      const t = await newTicket();
      await act(t, { type: "approve" }, asActor(u.mgr));
      await act(t, { type: "assign" }, asActor(u.staff));
      await act(t, { type: "start" }, asActor(u.staff));
      const resolvedAt = new Date("2026-12-28T12:00:00.000Z");
      await act(t, { type: "resolve" }, asActor(u.staff), { now: resolvedAt });
      const done = await act(t, { type: "close" }, asActor(u.req));

      expect(done).toMatchObject({ status: "DONE", version: 6, assigneeId: u.staff.id });
      expect(done.resolvedAt).toEqual(resolvedAt);
      expect((await audit(t.id)).map((e) => e.type)).toEqual(["APPROVED", "ROUTED", "ASSIGNED", "STATUS_CHANGED", "STATUS_CHANGED", "STATUS_CHANGED"]);
      expect((await audit(t.id)).map((e) => e.toStatus)).toEqual(["APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON", "RESOLVED", "DONE"]);
      expect(await fails(act(t, { type: "withdraw" }, asActor(u.req)))).toMatchObject({ code: "INVALID_STATE" });
    });

    it("request changes, resubmit, approve: the reason is in the history", async () => {
      const t = await newTicket();
      await act(t, { type: "request_changes", reason: "  Add a cost centre " }, asActor(u.mgr));
      expect(await reload(t.id)).toMatchObject({ status: "NEEDS_CHANGES", routedAt: null });
      await act(t, { type: "resubmit" }, asActor(u.req));
      await act(t, { type: "approve" }, asActor(u.mgr));
      expect(await reload(t.id)).toMatchObject({ status: "PENDING_ASSIGNMENT", version: 4 });
      const events = await audit(t.id);
      expect(events[0]).toMatchObject({ type: "CHANGES_REQUESTED", diff: { reason: "Add a cost centre" } });
      expect(events.map((e) => e.type)).toEqual(["CHANGES_REQUESTED", "STATUS_CHANGED", "APPROVED", "ROUTED"]);
    });

    it("reject ends the ticket and keeps it unrouted", async () => {
      const t = await newTicket();
      await act(t, { type: "reject", reason: "Budget is frozen" }, asActor(u.mgr));
      expect(await reload(t.id)).toMatchObject({ status: "REJECTED", routedAt: null });
      expect((await audit(t.id))[0]).toMatchObject({ type: "REJECTED", diff: { reason: "Budget is frozen" } });
      expect(await fails(act(t, { type: "approve" }, asActor(u.mgr)))).toMatchObject({ code: "INVALID_STATE" });
    });

    it.each(["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"] as const)("the requester can withdraw from %s", async (status) => {
      const t = await newTicket(status, status === "ASSIGNED" || status === "BEING_WORKED_ON" ? { assigneeId: u.staff.id } : {});
      expect(await act(t, { type: "withdraw" }, asActor(u.req))).toMatchObject({ status: "WITHDRAWN", version: 2 });
      expect((await audit(t.id)).map((e) => [e.type, e.fromStatus, e.toStatus])).toEqual([["WITHDRAWN", status, "WITHDRAWN"]]);
    });
  });

  describe("reassign", () => {
    it("a lead gives a ticket to another resolver; the status and the step timer do not change", async () => {
      const t = await newTicket("ASSIGNED", { assigneeId: u.staff.id, stepEnteredAt: new Date("2026-12-27T08:00:00.000Z") });
      const result = await act(t, { type: "reassign", assigneeId: u.staff2.id }, asActor(u.lead));
      expect(result).toMatchObject({ status: "ASSIGNED", assigneeId: u.staff2.id, version: 2 });
      expect(result.stepEnteredAt).toEqual(new Date("2026-12-27T08:00:00.000Z"));
      expect((await audit(t.id))[0]).toMatchObject({ type: "REASSIGNED", diff: { assignee: { from: u.staff.id, to: u.staff2.id } } });
    });

    it("from Pending Assignment it also makes the ticket Assigned", async () => {
      const t = await newTicket("PENDING_ASSIGNMENT");
      expect(await act(t, { type: "reassign", assigneeId: u.staff.id }, asActor(u.lead))).toMatchObject({ status: "ASSIGNED", assigneeId: u.staff.id });
    });

    it.each([
      ["someone from another group", () => u.hrStaff.id],
      ["a requester with no resolver role", () => u.outsider.id],
      ["an unknown id", () => "00000000-0000-0000-0000-000000000000"],
    ])("refuses %s as the new assignee and changes nothing", async (_n, id) => {
      const t = await newTicket("ASSIGNED", { assigneeId: u.staff.id });
      const error = await fails(act(t, { type: "reassign", assigneeId: id() }, asActor(u.lead)));
      expect(error).toMatchObject({ code: "VALIDATION" });
      expect(Object.keys(error.fields!)).toEqual(["assigneeId"]);
      expect(await reload(t.id)).toMatchObject({ version: 1, assigneeId: u.staff.id });
      expect(await audit(t.id)).toHaveLength(0);
    });

    it("refuses an inactive resolver", async () => {
      await db.user.update({ where: { id: u.staff2.id }, data: { active: false } });
      const t = await newTicket("ASSIGNED", { assigneeId: u.staff.id });
      expect(await fails(act(t, { type: "reassign", assigneeId: u.staff2.id }, asActor(u.lead)))).toMatchObject({ code: "VALIDATION" });
    });

    it("a plain resolver cannot reassign", async () => {
      const t = await newTicket("ASSIGNED", { assigneeId: u.staff.id });
      expect(await fails(act(t, { type: "reassign", assigneeId: u.staff2.id }, asActor(u.staff)))).toMatchObject({ code: "FORBIDDEN" });
    });
  });

  describe("errors leave no trace", () => {
    const untouched = async (t: Ticket) => {
      expect(await reload(t.id)).toMatchObject({ status: t.status, version: t.version, assigneeId: t.assigneeId });
      expect(await audit(t.id)).toHaveLength(0);
    };

    it("an unknown code is NOT_FOUND", async () => {
      expect(await fails(applyTransition(db, "TN-999999", { type: "approve" }, asActor(u.mgr)))).toMatchObject({ code: "NOT_FOUND", status: 404 });
    });

    it("a ticket the person cannot see is NOT_FOUND, never FORBIDDEN", async () => {
      const t = await newTicket();
      expect(await fails(act(t, { type: "approve" }, asActor(u.outsider)))).toMatchObject({ code: "NOT_FOUND" });
      expect(await fails(act(t, { type: "approve" }, asActor(u.staff)))).toMatchObject({ code: "NOT_FOUND" }); // not routed yet
      await untouched(t);
    });

    it("someone who can see it but may not act gets FORBIDDEN", async () => {
      const t = await newTicket();
      expect(await fails(act(t, { type: "approve" }, asActor(u.admin)))).toMatchObject({ code: "FORBIDDEN", status: 403 });
      expect(await fails(act(t, { type: "approve" }, asActor(u.req)))).toMatchObject({ code: "FORBIDDEN" }); // self-approval
      await untouched(t);
    });

    it("an event that does not fit the status is INVALID_STATE (409)", async () => {
      const t = await newTicket();
      expect(await fails(act(t, { type: "resolve" }, asActor(u.mgr)))).toMatchObject({ code: "INVALID_STATE", status: 409 });
      await untouched(t);
    });

    it("the second approval of the same ticket is INVALID_STATE, and adds no history", async () => {
      const t = await newTicket();
      await act(t, { type: "approve" }, asActor(u.mgr));
      expect(await fails(act(t, { type: "approve" }, asActor(u.mgr)))).toMatchObject({ code: "INVALID_STATE" });
      expect(await reload(t.id)).toMatchObject({ version: 2 });
      expect(await audit(t.id)).toHaveLength(2);
    });

    it("a missing reason is VALIDATION and changes nothing", async () => {
      const t = await newTicket();
      expect(await fails(act(t, { type: "reject", reason: "  " }, asActor(u.mgr)))).toMatchObject({ code: "VALIDATION", fields: { reason: ["is required"] } });
      await untouched(t);
    });
  });

  describe("version (optimistic lock)", () => {
    it("accepts the version the caller saw", async () => {
      const t = await newTicket();
      await expect(act(t, { type: "approve" }, asActor(u.mgr), { expectedVersion: 1 })).resolves.toMatchObject({ version: 2 });
    });

    it("refuses an older version with VERSION_CONFLICT (409) and changes nothing", async () => {
      const t = await newTicket();
      await db.ticket.update({ where: { id: t.id }, data: { title: "Edited meanwhile", version: 2 } }); // someone edited it
      const error = await fails(act(t, { type: "approve" }, asActor(u.mgr), { expectedVersion: 1 }));
      expect(error).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
      expect(await reload(t.id)).toMatchObject({ status: "WAITING_FOR_APPROVAL", version: 2 });
      expect(await audit(t.id)).toHaveLength(0);
    });

    it("does not tell a person who may not act about versions: FORBIDDEN comes first", async () => {
      const t = await newTicket();
      expect(await fails(act(t, { type: "approve" }, asActor(u.admin), { expectedVersion: 99 }))).toMatchObject({ code: "FORBIDDEN" });
    });

    it("INVALID_STATE comes before VERSION_CONFLICT", async () => {
      const t = await newTicket("PENDING_ASSIGNMENT");
      expect(await fails(act(t, { type: "approve" }, asActor(u.mgr), { expectedVersion: 99 }))).toMatchObject({ code: "INVALID_STATE" });
    });

    it("every change adds one to the version, even a reassign that keeps the status", async () => {
      const t = await newTicket("ASSIGNED", { assigneeId: u.staff.id });
      await act(t, { type: "reassign", assigneeId: u.staff2.id }, asActor(u.lead));
      await act(t, { type: "reassign", assigneeId: u.staff.id }, asActor(u.lead));
      expect((await reload(t.id)).version).toBe(3);
    });
  });

  describe("at the same moment", () => {
    it("of eight identical approvals, exactly one wins, and the history has one pair", async () => {
      const t = await newTicket();
      const clients = Array.from({ length: 8 }, () => createDb(url));
      try {
        const results = await Promise.allSettled(clients.map((c) => applyTransition(c, t.code, { type: "approve" }, asActor(u.mgr))));
        const won = results.filter((r) => r.status === "fulfilled");
        const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(won).toHaveLength(1);
        expect(lost).toHaveLength(7);
        for (const r of lost) expect(["VERSION_CONFLICT", "INVALID_STATE"]).toContain((r.reason as AppError).code);
        expect(await reload(t.id)).toMatchObject({ status: "PENDING_ASSIGNMENT", version: 2 });
        expect((await audit(t.id)).map((e) => e.type)).toEqual(["APPROVED", "ROUTED"]);
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });

    it("an approval and a withdrawal race: one wins, and the history matches the winner", async () => {
      const clients = Array.from({ length: 2 }, () => createDb(url));
      try {
        for (let round = 0; round < 6; round++) {
          const t = await newTicket();
          const [a, w] = await Promise.allSettled([
            applyTransition(clients[0], t.code, { type: "approve" }, asActor(u.mgr)),
            applyTransition(clients[1], t.code, { type: "withdraw" }, asActor(u.req)),
          ]);
          expect([a.status, w.status].sort(), `round ${round}`).toEqual(["fulfilled", "rejected"]);
          const final = await reload(t.id);
          const events = await audit(t.id);
          if (a.status === "fulfilled") {
            expect(final.status).toBe("PENDING_ASSIGNMENT");
            expect(events.map((e) => e.type)).toEqual(["APPROVED", "ROUTED"]);
          } else {
            expect(final.status).toBe("WITHDRAWN");
            expect(events.map((e) => e.type)).toEqual(["WITHDRAWN"]);
          }
          expect(final.version).toBe(2);
          expect(events.at(-1)!.toStatus).toBe(final.status); // the history ends where the ticket is
        }
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });
  });

  describe("all or nothing", () => {
    it("when writing the history fails, the ticket is not changed either", async () => {
      const t = await newTicket();
      // Make the second history line (ROUTED) impossible. The first one is written before it fails.
      await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" ADD CONSTRAINT "zz_test_no_routed" CHECK (type <> 'ROUTED')`);
      try {
        await expect(act(t, { type: "approve" }, asActor(u.mgr))).rejects.toThrow();
      } finally {
        await db.$executeRawUnsafe(`ALTER TABLE "AuditEvent" DROP CONSTRAINT "zz_test_no_routed"`);
      }
      expect(await reload(t.id)).toMatchObject({ status: "WAITING_FOR_APPROVAL", version: 1, routedAt: null });
      expect(await audit(t.id)).toHaveLength(0);
      // and it works again once the obstacle is gone
      await expect(act(t, { type: "approve" }, asActor(u.mgr))).resolves.toMatchObject({ version: 2 });
    });
  });

  describe("what is stored", () => {
    it("uses the time it is given for the ticket and for every line of the history of that change", async () => {
      const t = await newTicket();
      const now = new Date("2026-12-28T10:00:00.000Z");
      await act(t, { type: "approve" }, asActor(u.mgr), { now });
      expect((await audit(t.id)).map((e) => e.createdAt.toISOString())).toEqual(["2026-12-28T10:00:00.000Z", "2026-12-28T10:00:00.000Z"]);
    });

    it("keeps the history in the order the changes happened, whatever times the callers' clocks say", async () => {
      // A later change with an EARLIER clock time (a server whose clock is behind) must still come last.
      const t = await newTicket();
      await act(t, { type: "approve" }, asActor(u.mgr), { now: new Date("2026-12-28T12:00:00.000Z") });
      await act(t, { type: "assign" }, asActor(u.staff), { now: new Date("2026-12-28T09:00:00.000Z") });
      await act(t, { type: "start" }, asActor(u.staff), { now: new Date("2026-12-28T08:00:00.000Z") });
      expect((await audit(t.id)).map((e) => e.toStatus)).toEqual(["APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"]);
    });

    it("keeps only ids, statuses and the reason in the history, never the ticket text", async () => {
      const t = await newTicket();
      await act(t, { type: "reject", reason: "no" }, asActor(u.mgr));
      const stored = JSON.stringify((await audit(t.id)).map(({ seq, ...line }) => ({ ...line, seq: String(seq) }))); // BigInt cannot be stringified as it is
      expect(stored).not.toContain("Laptop keeps freezing");
      expect(stored).not.toContain("It freezes");
    });

    it("returns the ticket as it is stored after the change", async () => {
      const t = await newTicket();
      const result = await act(t, { type: "approve" }, asActor(u.mgr));
      expect(result).toEqual(await reload(t.id));
      expect(result.code).toBe(t.code);
    });
  });
});
