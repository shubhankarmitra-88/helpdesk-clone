import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { decide } from "@/features/approvals/server/service";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { addComment, deleteComment, editComment, listComments } = await import("@/features/comments/server/service");
const { createTicket } = await import("@/features/tickets/server/service");
const { loadTicketDetail } = await import("@/features/tickets/server/detail");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("comments (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "req" | "staff" | "hr" | "admin" | "outsider", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const NOW = new Date("2026-12-30T10:00:00.000Z");
  const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const itGroup = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const hrGroup = await db.group.findUniqueOrThrow({ where: { name: "HR" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    const mgr = await make("mgr", ["APPROVER", "REQUESTER"]);
    u = {
      mgr,
      req: await make("req", ["REQUESTER"], { managerId: mgr.id }),
      staff: await make("staff", ["RESOLVER", "REQUESTER"], { groupId: itGroup.id }),
      hr: await make("hr", ["RESOLVER"], { groupId: hrGroup.id }),
      admin: await make("admin", ["ADMIN"]),
      outsider: await make("outsider", ["REQUESTER"]),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  // VPN needs no approval: IT staff can see it at once.
  const raise = async (categoryKey = "vpn", subCategoryKey = "wifi", extra?: object) =>
    (await createTicket(db, actor(u.req), { categoryKey, subCategoryKey, title: "t", description: "d", ...(extra ? { extra } : {}) })).ticket.code;
  const say = (who: User, code: string, body: string, visibility = "PUBLIC", now = NOW) => addComment(db, actor(who), code, { body, visibility }, { now });
  const seen = async (who: User, code: string, now = NOW) => (await listComments(db, actor(who), code, { now })).map((c) => c.body);

  it("adds a comment and lists them in order, with names only", async () => {
    const code = await raise();
    expect(await say(u.req, code, "  Hello  ")).toMatchObject({ body: "Hello", visibility: "PUBLIC", author: { name: "req" }, edited: false, canChange: true });
    await say(u.staff, code, "Looking", "PUBLIC", after(1));
    expect(await seen(u.req, code)).toEqual(["Hello", "Looking"]);
    const list = await listComments(db, actor(u.req), code, { now: NOW });
    expect(list.map((c) => c.canChange)).toEqual([true, false]);
    for (const secret of [u.req.id, u.staff.id, "@x.test"]) expect(JSON.stringify(list)).not.toContain(secret);
  });

  it("never gives an internal note to anyone but the team and an admin", async () => {
    const code = await raise("hardware", "laptop", { justification: "j" });
    await decide(db, actor(u.mgr), code, "approve", {});
    await say(u.staff, code, "SECRET", "INTERNAL");
    await say(u.staff, code, "open", "PUBLIC", after(1));
    for (const who of [u.req, u.mgr]) {
      expect(await seen(who, code)).toEqual(["open"]);
      expect(JSON.stringify(await loadTicketDetail(db, actor(who), code))).not.toContain("SECRET");
    }
    for (const who of [u.staff, u.admin]) expect(await seen(who, code)).toEqual(["SECRET", "open"]);
  });

  it("lets only the right people write", async () => {
    const code = await raise();
    await expect(say(u.req, code, "x", "INTERNAL")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(say(u.admin, code, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    for (const who of [u.outsider, u.hr]) await expect(say(who, code, "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(listComments(db, actor(u.outsider), code)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(say(u.req, "TN-999999", "x")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.comment.count()).toBe(0);
  });

  it("checks the text and the visibility", async () => {
    const code = await raise();
    for (const body of [{}, { body: "  " , visibility: "PUBLIC" }, { body: "x".repeat(5001), visibility: "PUBLIC" }, { body: 5, visibility: "PUBLIC" }, { body: "a\u0000", visibility: "PUBLIC" }, { body: "x", visibility: "public" }, { body: "x" }, { body: "x", visibility: "PUBLIC", authorId: u.mgr.id }]) {
      await expect(addComment(db, actor(u.req), code, body)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    await say(u.req, code, `line one\nline two ${"😀".repeat(100)}`);
    expect(await db.comment.count()).toBe(1);
  });

  it("lets the author change or delete for 5 minutes, and keeps the row", async () => {
    const code = await raise();
    const c = await say(u.req, code, "first");
    expect(await editComment(db, actor(u.req), code, c.id, { body: "second" }, { now: after(299) })).toMatchObject({ body: "second", edited: true });
    await expect(editComment(db, actor(u.req), code, c.id, { body: "third" }, { now: after(301) })).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(deleteComment(db, actor(u.req), code, c.id, { now: after(301) })).rejects.toMatchObject({ code: "INVALID_STATE" });
    expect((await listComments(db, actor(u.req), code, { now: after(301) }))[0]!.canChange).toBe(false);
    await deleteComment(db, actor(u.req), code, c.id, { now: after(10) });
    expect(await seen(u.req, code)).toEqual([]);
    expect(await db.comment.count()).toBe(1);
    await expect(editComment(db, actor(u.req), code, c.id, { body: "x" }, { now: after(20) })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("does not let anyone change the comment of another person, or find one through another ticket", async () => {
    const code = await raise();
    const other = await raise();
    const mine = await say(u.staff, code, "note", "INTERNAL");
    const open = await say(u.staff, code, "open");
    await expect(editComment(db, actor(u.req), code, open.id, { body: "x" }, { now: NOW })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(editComment(db, actor(u.req), code, mine.id, { body: "x" }, { now: NOW })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteComment(db, actor(u.staff), other, open.id, { now: NOW })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(deleteComment(db, actor(u.staff), code, "junk", { now: NOW })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("tells the page who may write what", async () => {
    const code = await raise();
    expect(await loadTicketDetail(db, actor(u.req), code)).toMatchObject({ canComment: true, canCommentInternal: false, comments: [] });
    expect(await loadTicketDetail(db, actor(u.staff), code)).toMatchObject({ canComment: true, canCommentInternal: true });
    expect(await loadTicketDetail(db, actor(u.admin), code)).toMatchObject({ canComment: false, canCommentInternal: false });
  });
});
