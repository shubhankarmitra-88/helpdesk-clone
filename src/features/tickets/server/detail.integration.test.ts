import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { decide } from "@/features/approvals/server/service";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { loadTicketDetail } = await import("@/features/tickets/server/detail");
const { createTicket } = await import("@/features/tickets/server/service");
const { applyTransition } = await import("@/features/tickets/server/workflow/apply");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("loadTicketDetail (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "req" | "noMgr" | "lead" | "staff" | "outsider", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });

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
      noMgr: await make("nomgr", ["REQUESTER"]),
      staff: await make("staff", ["RESOLVER"], { groupId: it.id }),
      outsider: await make("outsider", ["REQUESTER"]),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const raise = async (x: User, over: Record<string, unknown> = {}) =>
    (await createTicket(db, actor(x), { categoryKey: "hardware", subCategoryKey: "laptop", title: "t", description: "d", extra: { justification: "Why", urgency: "expedited" }, ...over })).ticket;

  it("gives the ticket, the extra fields with their labels, and the history in order", async () => {
    const t = await raise(u.req);
    await decide(db, actor(u.mgr), t.code, "approve", {});
    const detail = await loadTicketDetail(db, actor(u.req), t.code);
    expect(detail.ticket).toMatchObject({ code: t.code, status: "PENDING_ASSIGNMENT" });
    expect(detail.fields).toEqual([{ label: "Justification", value: "Why" }, { label: "Urgency", value: "Expedited" }]);
    expect(detail.timeline.map((e) => [e.type, e.actor])).toEqual([["CREATED", "req"], ["APPROVED", "mgr"], ["ROUTED", "mgr"]]);
    expect(detail.approved).toBe(true);
  });

  it("still shows a stored value whose field was removed from the request type", async () => {
    const t = await raise(u.req);
    await db.ticket.update({ where: { code: t.code }, data: { extra: { justification: "Why", oldField: "kept" } } });
    expect((await loadTicketDetail(db, actor(u.req), t.code)).fields).toEqual([{ label: "Justification", value: "Why" }, { label: "oldField", value: "kept" }]);
  });

  it("gives the reason of a rejection and no ids or e-mail addresses", async () => {
    const t = await raise(u.req);
    await decide(db, actor(u.mgr), t.code, "reject", { reason: "No budget" });
    const detail = await loadTicketDetail(db, actor(u.req), t.code);
    expect(detail.timeline.at(-1)).toMatchObject({ type: "REJECTED", reason: "No budget" });
    expect(detail.approved).toBe(false);
    const text = JSON.stringify(detail);
    for (const secret of [u.req.id, u.mgr.id, "@x.test"]) expect(text).not.toContain(secret);
  });

  it("shows the name of the new assignee, not the id", async () => {
    const t = await raise(u.req, { categoryKey: "vpn", subCategoryKey: "wifi", extra: undefined });
    await applyTransition(db, t.code, { type: "reassign", assigneeId: u.staff.id }, actor(u.lead));
    const detail = await loadTicketDetail(db, actor(u.req), t.code);
    expect(detail.timeline.at(-1)).toMatchObject({ type: "REASSIGNED", assignee: "staff" });
    expect(JSON.stringify(detail)).not.toContain(u.staff.id);
  });

  it("says when the team lead approves because there is no manager", async () => {
    const t = await raise(u.noMgr);
    expect((await loadTicketDetail(db, actor(u.noMgr), t.code)).timeline[0]).toMatchObject({ byTeamLead: true });
    const own = await raise(u.req);
    expect((await loadTicketDetail(db, actor(u.req), own.code)).timeline[0]).toMatchObject({ byTeamLead: false });
  });

  it("shows the changes of an edit, and nothing it does not know", async () => {
    const t = await raise(u.req);
    const id = (await db.ticket.findUniqueOrThrow({ where: { code: t.code } })).id;
    await db.auditEvent.create({ data: { ticketId: id, actorId: u.req.id, type: "EDITED", diff: { description: { from: 375, to: 440 }, title: { from: "a", to: "b" }, secret: { from: "s3cret", to: "s3cret" } } } });
    const last = (await loadTicketDetail(db, actor(u.req), t.code)).timeline.at(-1)!;
    expect(last.changes).toEqual([{ field: "title", from: "a", to: "b" }, { field: "description", from: "375 chars", to: "440 chars" }]);
    expect(JSON.stringify(last)).not.toContain("s3cret");
  });

  it("lets only the approver decide, and only while the request waits", async () => {
    const t = await raise(u.req);
    const of = async (x: User) => loadTicketDetail(db, actor(x), t.code);
    expect(await of(u.mgr)).toMatchObject({ canDecide: true, backTo: "/approvals" });
    expect(await of(u.req)).toMatchObject({ canDecide: false, backTo: "/" });
    await decide(db, actor(u.mgr), t.code, "approve", {});
    expect(await of(u.mgr)).toMatchObject({ canDecide: false, backTo: "/approvals" });
    expect(await of(u.staff)).toMatchObject({ canDecide: false, backTo: "/queue" });
  });

  it("is not found for a person who may not see it, and for a ticket that does not exist", async () => {
    const t = await raise(u.req);
    for (const [who, code] of [[u.outsider, t.code], [u.staff, t.code], [u.req, "TN-999999"], [u.req, "junk"]] as const) {
      await expect(loadTicketDetail(db, actor(who), code)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    await expect(loadTicketDetail(db, actor(u.mgr), t.code)).resolves.toBeTruthy();
  });
});
