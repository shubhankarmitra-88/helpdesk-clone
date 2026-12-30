import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AuditEventType as DbAuditEventType, PrismaClient, TicketStatus as DbTicketStatus } from "@/generated/prisma/client";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";
import { AUDIT_EVENT_TYPES } from "@/features/tickets/server/workflow/audit";
import { TICKET_STATUSES, type TicketStatus } from "@/features/tickets/server/workflow/status";

// Compile-time links: the database enums and the code lists must hold exactly the same values.
const statusesCovered: Record<DbTicketStatus, true> = Object.fromEntries(TICKET_STATUSES.map((s) => [s, true])) as Record<TicketStatus, true>;
const auditCovered: Record<DbAuditEventType, true> = Object.fromEntries(AUDIT_EVENT_TYPES.map((t) => [t, true])) as Record<(typeof AUDIT_EVENT_TYPES)[number], true>;

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("ticket tables (integration)", () => {
  let db: PrismaClient;
  let ids: { requester: string; approver: string; assignee: string; group: string; category: string; subCategory: string };

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const [requester, approver, assignee] = await Promise.all(
      ["req", "mgr", "agent"].map((n) => db.user.create({ data: { email: `${n}@x.test`, name: n } })),
    );
    const category = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
    const sub = await db.subCategory.findFirstOrThrow({ where: { categoryId: category.id, key: "laptop" } });
    ids = { requester: requester.id, approver: approver.id, assignee: assignee.id, group: category.groupId, category: category.id, subCategory: sub.id };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const ticketData = (extra: Record<string, unknown> = {}) => ({
    title: "Laptop keeps freezing",
    description: "It freezes when I run AI tools.",
    status: "WAITING_FOR_APPROVAL" as const,
    requesterId: ids.requester,
    approverId: ids.approver,
    groupId: ids.group,
    categoryId: ids.category,
    subCategoryId: ids.subCategory,
    ...extra,
  });
  const newTicket = (extra: Record<string, unknown> = {}) => db.ticket.create({ data: ticketData(extra) });

  describe("a ticket", () => {
    it("is created with sensible defaults", async () => {
      const t = await newTicket();
      expect(t.code).toMatch(/^TN-\d{6}$/);
      expect(t).toMatchObject({ priority: "MEDIUM", version: 1, extra: {}, routedAt: null, resolvedAt: null, assigneeId: null });
      for (const d of [t.createdAt, t.updatedAt, t.stepEnteredAt]) expect(d).toBeInstanceOf(Date);
      expect(Math.abs(t.stepEnteredAt.getTime() - Date.now())).toBeLessThan(60_000);
    });

    it("can have no approver and no sub-category (categories like Other)", async () => {
      const t = await newTicket({ approverId: null, subCategoryId: null, status: "PENDING_ASSIGNMENT" });
      expect(t).toMatchObject({ approverId: null, subCategoryId: null });
    });

    it("stores the extra fields as JSON and reads them back", async () => {
      const extra = { itemName: "MacBook Pro", justification: "AI tools", urgency: "standard" };
      expect((await newTicket({ extra })).extra).toEqual(extra);
    });

    it("loads its people, category and group", async () => {
      const t = await db.ticket.findFirstOrThrow({
        where: { id: (await newTicket()).id },
        include: { requester: true, approver: true, assignee: true, category: true, subCategory: true, group: true },
      });
      expect([t.requester.email, t.approver?.email, t.assignee, t.category.key, t.subCategory?.key, t.group.name]).toEqual(["req@x.test", "mgr@x.test", null, "hardware", "laptop", "IT Help Desk"]);
    });
  });

  describe("ticket codes", () => {
    it("start at TN-000001 and count up", async () => {
      expect((await newTicket()).code).toBe("TN-000001");
      expect((await newTicket()).code).toBe("TN-000002");
    });

    it("are unique and gapless when many connections insert at once", async () => {
      const clients = Array.from({ length: 6 }, () => createDb(url));
      try {
        const created = await Promise.all(clients.flatMap((c) => Array.from({ length: 5 }, () => c.ticket.create({ data: ticketData() }))));
        const codes = created.map((t) => t.code);
        expect(new Set(codes).size).toBe(30);
        expect([...codes].sort()).toEqual(Array.from({ length: 30 }, (_, i) => `TN-${String(i + 1).padStart(6, "0")}`));
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });

    it("do not run out of digits or get cut at one million (Postgres lpad would cut a long number)", async () => {
      await db.$executeRawUnsafe("SELECT setval('ticket_code_seq', 999998)");
      const codes = [(await newTicket()).code, (await newTicket()).code, (await newTicket()).code];
      expect(codes).toEqual(["TN-999999", "TN-1000000", "TN-1000001"]);
    });

    it("are never reused: a rolled-back insert leaves a gap", async () => {
      await expect(
        db.$transaction(async (tx) => {
          await tx.ticket.create({ data: ticketData() });
          throw new Error("rollback");
        }),
      ).rejects.toThrow("rollback");
      expect((await newTicket()).code).toBe("TN-000002"); // TN-000001 was used by the rolled-back insert
      expect(await db.ticket.count()).toBe(1);
    });

    it("must be unique and must look like TN-<digits>", async () => {
      await newTicket({ code: "TN-000500" });
      await expect(newTicket({ code: "TN-000500" })).rejects.toThrow();
      for (const bad of ["XX-000001", "TN-12345", "tn-000001", "TN-00000A", "TN-000001 ", ""]) {
        await expect(newTicket({ code: bad }), bad).rejects.toThrow();
      }
      expect(await db.ticket.count()).toBe(1);
    });
  });

  describe("limits in the database (a second line of defense behind the validator)", () => {
    it("title: 1 to 200 characters, not only spaces", async () => {
      await expect(newTicket({ title: "a".repeat(200) })).resolves.toBeDefined();
      await expect(newTicket({ title: "😀".repeat(200) })).resolves.toBeDefined(); // counted in characters
      for (const title of ["", "   ", "\n\t", "a".repeat(201)]) await expect(newTicket({ title }), JSON.stringify(title.slice(0, 10))).rejects.toThrow();
    });

    it("description: 1 to 9900 characters, not only spaces", async () => {
      await expect(newTicket({ description: "d".repeat(9900) })).resolves.toBeDefined();
      for (const description of ["", "   ", "d".repeat(9901)]) await expect(newTicket({ description })).rejects.toThrow();
    });

    it("version starts at 1 and cannot be below 1", async () => {
      await expect(newTicket({ version: 0 })).rejects.toThrow();
      await expect(newTicket({ version: -3 })).rejects.toThrow();
    });
  });

  describe("idempotency key (a repeated request must not create a second ticket)", () => {
    it("is optional: many tickets can have no key", async () => {
      await newTicket();
      await newTicket();
      expect((await db.ticket.findMany()).map((t) => t.idempotencyKey)).toEqual([null, null]);
    });

    it("is unique for one requester", async () => {
      await newTicket({ idempotencyKey: "abc-123" });
      await expect(newTicket({ idempotencyKey: "abc-123" })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(1);
    });

    it("may be reused by a different requester (two people can pick the same key)", async () => {
      const other = await db.user.create({ data: { email: "other@x.test", name: "other" } });
      await newTicket({ idempotencyKey: "same-key" });
      await expect(newTicket({ idempotencyKey: "same-key", requesterId: other.id })).resolves.toBeDefined();
    });

    it.each([["a"], ["A-b_c.d:e"], ["x".repeat(128)], ["550e8400-e29b-41d4-a716-446655440000"]])("accepts the key %j", async (idempotencyKey) => {
      await expect(newTicket({ idempotencyKey })).resolves.toMatchObject({ idempotencyKey });
    });

    it.each([[""], [" "], ["has space"], ["x".repeat(129)], ["new\nline"], ["semi;colon"], ["quote\""], ["emoji😀"]])("rejects the key %j", async (idempotencyKey) => {
      await expect(newTicket({ idempotencyKey })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(0);
    });
  });

  describe("optimistic locking (how the service will use `version`)", () => {
    it("lets the first writer win and refuses a stale one", async () => {
      const t = await newTicket();
      const first = await db.ticket.updateMany({ where: { id: t.id, version: 1 }, data: { title: "First edit", version: { increment: 1 } } });
      const stale = await db.ticket.updateMany({ where: { id: t.id, version: 1 }, data: { title: "Stale edit", version: { increment: 1 } } });
      expect([first.count, stale.count]).toEqual([1, 0]);
      expect(await db.ticket.findUniqueOrThrow({ where: { id: t.id } })).toMatchObject({ title: "First edit", version: 2 });
    });
  });

  describe("links to other tables are protected (nothing is hard-deleted)", () => {
    // Each ticket here points to rows that NOTHING ELSE depends on, so only the ticket's own link can block the delete.
    const isolated = async () => {
      const group = await db.group.create({ data: { name: "Isolated group" } });
      const category = await db.category.create({ data: { key: "isolated", name: "Isolated", icon: "x", position: 99, needsApproval: false, fieldSchema: [], groupId: group.id } });
      const sub = await db.subCategory.create({ data: { categoryId: category.id, key: "iso-sub", name: "Iso sub", position: 1 } });
      const lonely = await db.user.create({ data: { email: "lonely@x.test", name: "Lonely" } });
      await newTicket({ groupId: group.id, categoryId: category.id, subCategoryId: sub.id, requesterId: lonely.id, approverId: lonely.id, assigneeId: lonely.id });
      return { group, category, sub, lonely };
    };

    it("cannot delete the group of a ticket", async () => {
      // A ticket keeps a snapshot of the group, which can differ from its category's group.
      // This group has no category at all, so only the ticket's own link can block the delete.
      const onlyTicketGroup = await db.group.create({ data: { name: "Only the ticket uses me" } });
      await newTicket({ groupId: onlyTicketGroup.id });
      await expect(db.group.delete({ where: { id: onlyTicketGroup.id } })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(1);
    });

    it("cannot delete the sub-category of a ticket", async () => {
      const { sub } = await isolated();
      await expect(db.subCategory.delete({ where: { id: sub.id } })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(1);
    });

    it("cannot delete the category of a ticket (its sub-category is removed from the way first)", async () => {
      const { category } = await isolated();
      await db.$executeRawUnsafe(`UPDATE "Ticket" SET "subCategoryId" = NULL`);
      await db.subCategory.deleteMany({ where: { categoryId: category.id } });
      await expect(db.category.delete({ where: { id: category.id } })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(1);
    });

    it("cannot delete the requester, the approver or the assignee of a ticket", async () => {
      const { lonely } = await isolated();
      await expect(db.user.delete({ where: { id: lonely.id } })).rejects.toThrow();
      expect(await db.ticket.count()).toBe(1);
      for (const column of ["approverId", "assigneeId"] as const) {
        await db.$executeRawUnsafe(`UPDATE "Ticket" SET "requesterId" = '${ids.requester}', "approverId" = NULL, "assigneeId" = NULL`);
        await db.$executeRawUnsafe(`UPDATE "Ticket" SET "${column}" = '${lonely.id}'`);
        await expect(db.user.delete({ where: { id: lonely.id } }), column).rejects.toThrow();
      }
    });

    it("rejects a ticket that points to something that does not exist", async () => {
      await expect(newTicket({ requesterId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow();
      await expect(newTicket({ categoryId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow();
      await expect(newTicket({ groupId: "00000000-0000-0000-0000-000000000000" })).rejects.toThrow();
    });
  });

  describe("the database fills in defaults itself (a script or another writer that skips Prisma)", () => {
    it("code, priority, extra, version and times, with a raw INSERT", async () => {
      await db.$executeRawUnsafe(
        `INSERT INTO "Ticket" (id, title, description, status, "requesterId", "groupId", "categoryId", "updatedAt")
         VALUES (gen_random_uuid(), 'Raw insert', 'No Prisma here', 'WAITING_FOR_APPROVAL', '${ids.requester}', '${ids.group}', '${ids.category}', now())`,
      );
      const t = await db.ticket.findFirstOrThrow({ where: { title: "Raw insert" } });
      expect(t).toMatchObject({ code: "TN-000001", priority: "MEDIUM", extra: {}, version: 1, routedAt: null, resolvedAt: null });
      expect(Math.abs(t.stepEnteredAt.getTime() - Date.now())).toBeLessThan(60_000);
      expect(Math.abs(t.createdAt.getTime() - Date.now())).toBeLessThan(60_000);
    });

    it("applies the same limits to a raw INSERT", async () => {
      await expect(
        db.$executeRawUnsafe(
          `INSERT INTO "Ticket" (id, title, description, status, "requesterId", "groupId", "categoryId", "updatedAt")
           VALUES (gen_random_uuid(), '   ', 'x', 'WAITING_FOR_APPROVAL', '${ids.requester}', '${ids.group}', '${ids.category}', now())`,
        ),
      ).rejects.toThrow();
    });
  });

  describe("enums match the code", () => {
    it("TicketStatus in the database equals TICKET_STATUSES, in order", async () => {
      const rows = await db.$queryRaw<{ label: string }[]>`SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'TicketStatus' ORDER BY e.enumsortorder`;
      expect(rows.map((r) => r.label)).toEqual([...TICKET_STATUSES]);
      expect(Object.keys(statusesCovered)).toHaveLength(10);
    });

    it("AuditEventType in the database equals AUDIT_EVENT_TYPES, in order", async () => {
      const rows = await db.$queryRaw<{ label: string }[]>`SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'AuditEventType' ORDER BY e.enumsortorder`;
      expect(rows.map((r) => r.label)).toEqual([...AUDIT_EVENT_TYPES]);
      expect(Object.keys(auditCovered)).toHaveLength(14);
    });

    it("Priority is LOW, MEDIUM, HIGH, CRITICAL and defaults to MEDIUM", async () => {
      const rows = await db.$queryRaw<{ label: string }[]>`SELECT e.enumlabel AS label FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'Priority' ORDER BY e.enumsortorder`;
      expect(rows.map((r) => r.label)).toEqual(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
    });

    it("refuses a status that is not in the list", async () => {
      await expect(db.$executeRawUnsafe(`UPDATE "Ticket" SET status = 'ARCHIVED'`)).rejects.toThrow();
    });
  });

  describe("indexes for the lists the app will show", () => {
    it("exist for requester, approver, assignee and group queues", async () => {
      const rows = await db.$queryRaw<{ indexname: string }[]>`SELECT indexname FROM pg_indexes WHERE tablename = 'Ticket'`;
      const names = rows.map((r) => r.indexname);
      for (const expected of ["Ticket_requesterId_createdAt_idx", "Ticket_groupId_status_idx", "Ticket_approverId_status_idx", "Ticket_assigneeId_status_idx", "Ticket_code_key"]) {
        expect(names, expected).toContain(expected);
      }
    });
  });

  describe("the audit log", () => {
    const event = (ticketId: string, extra: Record<string, unknown> = {}) => ({ ticketId, actorId: ids.requester, type: "CREATED" as const, toStatus: "WAITING_FOR_APPROVAL" as const, ...extra });

    it("stores an event with who, what, the status change and a JSON diff", async () => {
      const t = await newTicket();
      const e = await db.auditEvent.create({ data: event(t.id, { type: "EDITED", fromStatus: "WAITING_FOR_APPROVAL", diff: { description: { from: 375, to: 440 } } }) });
      expect(e).toMatchObject({ ticketId: t.id, actorId: ids.requester, type: "EDITED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "WAITING_FOR_APPROVAL", diff: { description: { from: 375, to: 440 } } });
      expect(e.createdAt).toBeInstanceOf(Date);
    });

    it("allows a system event (no actor), and no status change or diff", async () => {
      const t = await newTicket();
      const e = await db.auditEvent.create({ data: { ticketId: t.id, type: "NUDGED" } });
      expect(e).toMatchObject({ actorId: null, fromStatus: null, toStatus: null, diff: null });
    });

    it("numbers every event with a database sequence (seq), in the order they were written", async () => {
      const t = await newTicket();
      for (const type of ["CREATED", "EDITED", "APPROVED"] as const) await db.auditEvent.create({ data: event(t.id, { type }) });
      const list = await db.auditEvent.findMany({ where: { ticketId: t.id }, orderBy: { seq: "asc" } });
      expect(list.map((e) => e.type)).toEqual(["CREATED", "EDITED", "APPROVED"]);
      expect(list[1].seq > list[0].seq && list[2].seq > list[1].seq).toBe(true);
    });

    it("keeps the write order even when the stored times disagree (clocks differ between servers)", async () => {
      const t = await newTicket();
      await db.auditEvent.create({ data: event(t.id, { type: "CREATED", createdAt: new Date("2030-01-01T00:00:00Z") }) });
      await db.auditEvent.create({ data: event(t.id, { type: "EDITED", createdAt: new Date("2020-01-01T00:00:00Z") }) });
      const list = await db.auditEvent.findMany({ where: { ticketId: t.id }, orderBy: { seq: "asc" } });
      expect(list.map((e) => e.type)).toEqual(["CREATED", "EDITED"]);
    });

    it("gives each event a different seq, even for 30 events written by 6 connections at once", async () => {
      const t = await newTicket();
      const clients = Array.from({ length: 6 }, () => createDb(url));
      try {
        await Promise.all(clients.flatMap((c) => Array.from({ length: 5 }, () => c.auditEvent.create({ data: event(t.id) }))));
        const seqs = (await db.auditEvent.findMany({ select: { seq: true } })).map((e) => e.seq);
        expect(new Set(seqs).size).toBe(30);
      } finally {
        await Promise.all(clients.map((c) => c.$disconnect()));
      }
    });

    it("never lets the seq be changed (the audit log is immutable)", async () => {
      const t = await newTicket();
      const e = await db.auditEvent.create({ data: event(t.id) });
      await expect(db.auditEvent.update({ where: { id: e.id }, data: { seq: BigInt(999) } })).rejects.toThrow(/immutable/i);
    });

    it("rejects an event for a ticket that does not exist", async () => {
      await expect(db.auditEvent.create({ data: event("00000000-0000-0000-0000-000000000000") })).rejects.toThrow();
    });

    describe("is immutable", () => {
      it("rejects UPDATE, whatever the column", async () => {
        const t = await newTicket();
        const e = await db.auditEvent.create({ data: event(t.id) });
        await expect(db.auditEvent.update({ where: { id: e.id }, data: { type: "REJECTED" } })).rejects.toThrow(/immutable/i);
        await expect(db.auditEvent.update({ where: { id: e.id }, data: { diff: { forged: true } } })).rejects.toThrow(/immutable/i);
        await expect(db.auditEvent.updateMany({ data: { actorId: null } })).rejects.toThrow(/immutable/i);
        await expect(db.$executeRawUnsafe(`UPDATE "AuditEvent" SET "createdAt" = now() - interval '1 year'`)).rejects.toThrow(/immutable/i);
      });

      it("rejects DELETE, one row or all rows", async () => {
        const t = await newTicket();
        const e = await db.auditEvent.create({ data: event(t.id) });
        await expect(db.auditEvent.delete({ where: { id: e.id } })).rejects.toThrow(/immutable/i);
        await expect(db.auditEvent.deleteMany()).rejects.toThrow(/immutable/i);
        await expect(db.$executeRawUnsafe(`DELETE FROM "AuditEvent"`)).rejects.toThrow(/immutable/i);
      });

      it("leaves the row exactly as it was after those attempts", async () => {
        const t = await newTicket();
        const e = await db.auditEvent.create({ data: event(t.id, { diff: { a: 1 } }) });
        await db.auditEvent.update({ where: { id: e.id }, data: { type: "REJECTED" } }).catch(() => undefined);
        await db.auditEvent.deleteMany().catch(() => undefined);
        expect(await db.auditEvent.findUniqueOrThrow({ where: { id: e.id } })).toEqual(e);
      });

      it("keeps a ticket that has history: the ticket cannot be deleted", async () => {
        const t = await newTicket();
        await db.auditEvent.create({ data: event(t.id) });
        await expect(db.ticket.delete({ where: { id: t.id } })).rejects.toThrow();
        expect(await db.ticket.count()).toBe(1);
      });

      it("still lets a ticket change: only the audit log is frozen", async () => {
        const t = await newTicket();
        await expect(db.ticket.update({ where: { id: t.id }, data: { status: "APPROVED", routedAt: new Date() } })).resolves.toMatchObject({ status: "APPROVED" });
      });

      it("can be emptied by the test helper (TRUNCATE) so tests start clean", async () => {
        const t = await newTicket();
        await db.auditEvent.create({ data: event(t.id) });
        await resetDb(db);
        expect(await db.auditEvent.count()).toBe(0);
        expect(await db.ticket.count()).toBe(0);
      });
    });
  });
});
