import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { seedCatalog } from "@/features/catalog/server/seed";
import type { PolicyUser } from "@/shared/auth/policy";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { approveByLink, createApprovalLink, readApprovalLink } = await import("@/features/approvals/server/links");
const { createTicket } = await import("@/features/tickets/server/service");
const { applyTransition } = await import("@/features/tickets/server/workflow/apply");

const url = process.env.TEST_DATABASE_URL;
const HOUR = 3_600_000;
const T0 = new Date("2026-12-10T10:00:00.000Z");
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);

describe.skipIf(!url)("approval links (integration)", () => {
  let db: PrismaClient;
  let mgr: User;
  let req: User;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const raise = () => createTicket(db, actor(req), { categoryKey: "hardware", subCategoryKey: "laptop", title: "New laptop", description: "mine is slow", extra: { justification: "builds" } }, { now: T0 });
  const link = async (code: string, when = T0) => createApprovalLink(db, { ticketId: (await db.ticket.findUniqueOrThrow({ where: { code } })).id, approverId: mgr.id }, when);
  const gone = { code: "GONE" };
  const status = async (code: string) => (await db.ticket.findUniqueOrThrow({ where: { code } })).status;

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    mgr = await db.user.create({ data: { email: "mgr@x.test", name: "Mgr", roles: ["APPROVER", "REQUESTER"] } });
    req = await db.user.create({ data: { email: "req@x.test", name: "Rita", roles: ["REQUESTER"], managerId: mgr.id } });
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  it("shows the request without changing anything, and stores only a hash of the token", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(await db.approvalLink.findMany())).not.toContain(token);
    for (let i = 0; i < 2; i++) {
      expect(await readApprovalLink(db, token, at(1))).toMatchObject({ code: ticket.code, title: "New laptop", requester: "Rita", approver: "Mgr", description: "mine is slow", fields: [{ label: "Justification", value: "builds" }, { label: "Urgency", value: "Standard" }], version: 1 });
    }
    expect(await status(ticket.code)).toBe("WAITING_FOR_APPROVAL");
  });

  it("approves once, and the history says it came from the email link", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    expect(await approveByLink(db, token, { expectedVersion: 1 }, at(1))).toEqual({ code: ticket.code });
    expect(await status(ticket.code)).toBe("PENDING_ASSIGNMENT");
    const events = await db.auditEvent.findMany({ where: { type: "APPROVED" } });
    expect(events).toMatchObject([{ actorId: mgr.id, diff: { via: "email_link" } }]);
    await expect(approveByLink(db, token, {}, at(1))).rejects.toMatchObject(gone);
    expect(await readApprovalLink(db, token, at(1))).toBeNull();
  });

  it("two clicks at the same moment approve once", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    const results = await Promise.allSettled([1, 2, 3].map(() => approveByLink(db, token, {}, at(1))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // The others are told the link is used, not that the request changed.
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject(gone);
    expect(await db.auditEvent.count({ where: { type: "APPROVED" } })).toBe(1);
  });

  it("does not open a used link, even while the request still waits", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    await db.approvalLink.updateMany({ data: { usedAt: T0 } });
    expect(await readApprovalLink(db, token, at(1))).toBeNull();
    await expect(approveByLink(db, token, {}, at(1))).rejects.toMatchObject(gone);
  });

  it("stops working after 72 hours", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    expect(await readApprovalLink(db, token, at(71.9))).not.toBeNull();
    expect(await readApprovalLink(db, token, at(72))).toBeNull();
    await expect(approveByLink(db, token, {}, at(72))).rejects.toMatchObject(gone);
  });

  it("does not work for a wrong token, a deactivated approver, or a changed approver", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    for (const bad of ["", "x", token.slice(1) + "A", `${token}A`]) await expect(approveByLink(db, bad, {}, at(1))).rejects.toMatchObject(gone);
    await db.user.update({ where: { id: mgr.id }, data: { active: false } });
    await expect(approveByLink(db, token, {}, at(1))).rejects.toMatchObject(gone);
    await db.user.update({ where: { id: mgr.id }, data: { active: true } });
    const other = await db.user.create({ data: { email: "other@x.test", name: "Other", roles: ["APPROVER"] } });
    await db.ticket.updateMany({ data: { approverId: other.id } });
    await expect(approveByLink(db, token, {}, at(1))).rejects.toMatchObject(gone);
    expect(await status(ticket.code)).toBe("WAITING_FOR_APPROVAL");
  });

  it("is dead once the request was sent back, also after it is sent again", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    await applyTransition(db, ticket.code, { type: "request_changes", reason: "which model?" }, actor(mgr), { now: at(1) });
    await expect(approveByLink(db, token, {}, at(2))).rejects.toMatchObject(gone);
    await applyTransition(db, ticket.code, { type: "resubmit" }, actor(req), { now: at(3) });
    await expect(approveByLink(db, token, {}, at(4))).rejects.toMatchObject(gone);
    expect(await approveByLink(db, await link(ticket.code, at(4)), {}, at(5))).toEqual({ code: ticket.code });
  });

  it("refuses a page that is out of date, and the link still works for the new content", async () => {
    const { ticket } = await raise();
    const token = await link(ticket.code);
    await db.ticket.updateMany({ data: { title: "A much dearer laptop", version: 2 } });
    await expect(approveByLink(db, token, { expectedVersion: 1 }, at(1))).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await approveByLink(db, token, { expectedVersion: 2 }, at(1))).toEqual({ code: ticket.code });
  });
});
