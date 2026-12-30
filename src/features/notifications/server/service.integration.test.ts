import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { decide } from "@/features/approvals/server/service";
import { seedCatalog } from "@/features/catalog/server/seed";
import type { PolicyUser } from "@/shared/auth/policy";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { listNotifications, markRead } = await import("@/features/notifications/server/service");
const { createTicket } = await import("@/features/tickets/server/service");
const { applyTransition } = await import("@/features/tickets/server/workflow/apply");
const { addComment } = await import("@/features/comments/server/service");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("notifications (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "req" | "staff" | "lead" | "gone" | "member", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const types = async (who: User) => (await listNotifications(db, actor(who))).items.map((n) => n.type);

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const it = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    const mgr = await make("mgr", ["APPROVER", "REQUESTER"]);
    u = {
      mgr,
      req: await make("req", ["REQUESTER"], { managerId: mgr.id }),
      staff: await make("staff", ["RESOLVER"], { groupId: it.id }),
      lead: await make("lead", ["LEAD"], { groupId: it.id }),
      gone: await make("gone", ["RESOLVER"], { groupId: it.id, active: false }),
      member: await make("member", ["REQUESTER"], { groupId: it.id }),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const hardware = async () => (await createTicket(db, actor(u.req), { categoryKey: "hardware", subCategoryKey: "laptop", title: "New laptop", description: "d", extra: { justification: "j" } })).ticket.code;

  it("follows a request: approver, then requester and team, and only people who may see it", async () => {
    const code = await hardware();
    expect(await types(u.mgr)).toEqual(["APPROVAL_NEEDED"]);
    expect(await types(u.staff)).toEqual([]);
    await decide(db, actor(u.mgr), code, "approve", {});
    expect(await types(u.req)).toEqual(["APPROVED"]);
    expect(await types(u.staff)).toEqual(["NEW_IN_QUEUE"]);
    expect(await types(u.lead)).toEqual(["NEW_IN_QUEUE"]);
    for (const nobody of [u.gone, u.member]) expect(await db.notification.count({ where: { userId: nobody.id } })).toBe(0);
    await applyTransition(db, code, { type: "assign" }, actor(u.staff));
    expect(await types(u.req)).toEqual(["PICKED_UP", "APPROVED"]);
  });

  it("gives ticket number and title, and no ids of people", async () => {
    const code = await hardware();
    const { items, unread } = await listNotifications(db, actor(u.mgr));
    expect(unread).toBe(1);
    expect(items[0]).toMatchObject({ code, title: "New laptop", read: false });
    for (const secret of [u.req.id, u.mgr.id, "@x.test"]) expect(JSON.stringify(items)).not.toContain(secret);
  });

  it("never tells the requester about an internal note", async () => {
    const code = await hardware();
    await decide(db, actor(u.mgr), code, "approve", {});
    await applyTransition(db, code, { type: "assign" }, actor(u.staff));
    const before = await types(u.req);
    await addComment(db, actor(u.lead), code, { body: "SECRET", visibility: "INTERNAL" });
    expect(await types(u.req)).toEqual(before);
    expect((await types(u.staff))[0]).toBe("COMMENT");
    await addComment(db, actor(u.staff), code, { body: "hello", visibility: "PUBLIC" });
    expect((await types(u.req))[0]).toBe("COMMENT");
  });

  it("tells an assignee who left the team nothing more", async () => {
    const code = await hardware();
    await decide(db, actor(u.mgr), code, "approve", {});
    await applyTransition(db, code, { type: "assign" }, actor(u.staff));
    await db.user.update({ where: { id: u.staff.id }, data: { groupId: null } });
    const before = await db.notification.count({ where: { userId: u.staff.id } });
    await addComment(db, actor(u.req), code, { body: "any news?", visibility: "PUBLIC" });
    await addComment(db, actor(u.lead), code, { body: "SECRET", visibility: "INTERNAL" });
    expect(await db.notification.count({ where: { userId: u.staff.id } })).toBe(before);
  });

  // They can still see the request, as its requester, but no longer the internal notes.
  it("tells nothing about an internal note to a requester who was also the assignee and left the team", async () => {
    const it = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const own = await db.user.create({ data: { email: "own@x.test", name: "own", roles: ["REQUESTER", "RESOLVER"], groupId: it.id } });
    const code = (await createTicket(db, actor(own), { categoryKey: "vpn", subCategoryKey: "wifi", title: "t", description: "d" })).ticket.code;
    await applyTransition(db, code, { type: "assign" }, actor(own));
    await db.user.update({ where: { id: own.id }, data: { groupId: null } });
    await addComment(db, actor(u.lead), code, { body: "SECRET", visibility: "INTERNAL" });
    expect(await db.notification.count({ where: { userId: own.id, type: "COMMENT" } })).toBe(0);
  });

  it("hides a notification from a person who can no longer see the request", async () => {
    const code = await hardware();
    await decide(db, actor(u.mgr), code, "approve", {});
    await db.user.update({ where: { id: u.staff.id }, data: { groupId: null } });
    const moved = await db.user.findUniqueOrThrow({ where: { id: u.staff.id } });
    expect(await listNotifications(db, actor(moved))).toEqual({ items: [], unread: 0 });
  });

  it("marks only my own notifications as read, one or all", async () => {
    const code = await hardware();
    await decide(db, actor(u.mgr), code, "approve", {});
    const mine = (await listNotifications(db, actor(u.req))).items[0]!.id;
    await markRead(db, actor(u.staff), { ids: [mine] });
    expect((await listNotifications(db, actor(u.req))).unread).toBe(1);
    await markRead(db, actor(u.req), { ids: [mine] });
    expect((await listNotifications(db, actor(u.req))).unread).toBe(0);
    await markRead(db, actor(u.staff), { all: true });
    expect((await listNotifications(db, actor(u.staff))).unread).toBe(0);
    expect((await listNotifications(db, actor(u.lead))).unread).toBe(1);
    for (const body of [{}, { ids: "x" }, { ids: [1] }, { all: "yes" }, { ids: [], all: true }, { userId: u.req.id }]) {
      await expect(markRead(db, actor(u.req), body)).rejects.toMatchObject({ code: "VALIDATION" });
    }
  });

  it("writes nothing when the change itself fails", async () => {
    const code = await hardware();
    const before = await db.notification.count();
    await expect(applyTransition(db, code, { type: "reject", reason: "" }, actor(u.mgr))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(applyTransition(db, code, { type: "approve" }, actor(u.mgr), { expectedVersion: 99 })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await db.notification.count()).toBe(before);
  });
});
