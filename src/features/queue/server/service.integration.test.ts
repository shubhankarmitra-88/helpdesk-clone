import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";
import { parseInboxQuery } from "@/features/tickets/server/query";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { listQueue } = await import("@/features/queue/server/service");
const { assignTicket, changeStatus } = await import("@/features/queue/server/actions");
const { createTicket } = await import("@/features/tickets/server/service");
const { loadTicketDetail } = await import("@/features/tickets/server/detail");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("the resolver queue (integration)", () => {
  let db: PrismaClient;
  let u: Record<"req" | "lead" | "staff" | "staff2" | "gone" | "hr" | "admin", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const query = (q = "") => parseInboxQuery(new URLSearchParams(q));

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const itGroup = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const hrGroup = await db.group.findUniqueOrThrow({ where: { name: "HR" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    u = {
      req: await make("req", ["REQUESTER"]),
      lead: await make("lead", ["LEAD", "RESOLVER"], { groupId: itGroup.id }),
      staff: await make("staff", ["RESOLVER"], { groupId: itGroup.id }),
      staff2: await make("staff2", ["RESOLVER"], { groupId: itGroup.id }),
      gone: await make("gone", ["RESOLVER"], { groupId: itGroup.id, active: false }),
      hr: await make("hr", ["RESOLVER"], { groupId: hrGroup.id }),
      admin: await make("admin", ["ADMIN"]),
    };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  // VPN needs no approval, so the request is in the queue of IT at once.
  const raise = async (title: string) => (await createTicket(db, actor(u.req), { categoryKey: "vpn", subCategoryKey: "wifi", title, description: "d" })).ticket;
  const titles = async (who: User, q = "") => (await listQueue(db, actor(who), query(q))).items.map((i) => i.title);

  it("lists the open requests of my group, the one waiting longest first", async () => {
    await raise("one");
    const two = await raise("two");
    await createTicket(db, actor(u.req), { categoryKey: "other", title: "for HR", description: "d" });
    await assignTicket(db, actor(u.staff), two.code, {});
    expect(await titles(u.staff)).toEqual(["one", "two"]);
    expect(await titles(u.hr)).toEqual(["for HR"]);
    const items = (await listQueue(db, actor(u.lead), query())).items;
    expect(items[1]).toMatchObject({ code: two.code, status: "ASSIGNED", requester: { name: "req" }, assignee: { name: "staff" }, category: { name: "VPN / Network" } });
    expect(JSON.stringify(items)).not.toContain(u.staff.id);
  });

  it("leaves out requests that wait for approval, are resolved or are withdrawn", async () => {
    for (const status of ["WAITING_FOR_APPROVAL", "RESOLVED", "DONE", "WITHDRAWN"] as const) {
      const t = await raise(status);
      await db.ticket.update({ where: { code: t.code }, data: { status } });
    }
    expect(await titles(u.staff)).toEqual([]);
  });

  it("pages with a cursor and filters by priority", async () => {
    for (const title of ["a", "b", "c"]) await raise(title);
    const first = await listQueue(db, actor(u.staff), query("limit=2"));
    expect(first.items.map((i) => i.title)).toEqual(["a", "b"]);
    expect(await titles(u.staff, `limit=2&cursor=${first.nextCursor}`)).toEqual(["c"]);
    expect(await titles(u.staff, "priority=HIGH")).toEqual([]);
  });

  it("is only for resolvers and leads", async () => {
    for (const who of [u.req, u.admin]) await expect(listQueue(db, actor(who), query())).rejects.toMatchObject({ code: "FORBIDDEN" });
    await raise("x");
    expect(await titles({ ...u.staff, groupId: null })).toEqual([]);
  });

  it("goes from pick up to start, resolve and close", async () => {
    const t = await raise("path");
    expect(await assignTicket(db, actor(u.staff), t.code, {})).toMatchObject({ status: "ASSIGNED", assignee: { name: "staff" } });
    expect(await changeStatus(db, actor(u.staff), t.code, { status: "BEING_WORKED_ON" })).toMatchObject({ status: "BEING_WORKED_ON" });
    expect(await changeStatus(db, actor(u.staff), t.code, { status: "RESOLVED" })).toMatchObject({ status: "RESOLVED" });
    await expect(changeStatus(db, actor(u.staff), t.code, { status: "DONE" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await changeStatus(db, actor(u.req), t.code, { status: "DONE" })).toMatchObject({ status: "DONE" });
  });

  it("lets a lead give it to someone else, and nobody else", async () => {
    const t = await raise("x");
    await expect(assignTicket(db, actor(u.staff), t.code, { assigneeId: u.staff2.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await assignTicket(db, actor(u.lead), t.code, { assigneeId: u.staff2.id })).toMatchObject({ assignee: { name: "staff2" } });
    await expect(assignTicket(db, actor(u.lead), t.code, { assigneeId: u.hr.id })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("checks the body and writes nothing", async () => {
    const t = await raise("x");
    for (const body of [{ assigneeId: 5 }, { assigneeId: "" }, { other: 1 }, { expectedVersion: 0 }]) {
      await expect(assignTicket(db, actor(u.lead), t.code, body)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    for (const body of [{}, { status: "WITHDRAWN" }, { status: "constructor" }, { status: "RESOLVED", x: 1 }]) {
      await expect(changeStatus(db, actor(u.staff), t.code, body)).rejects.toMatchObject({ code: "VALIDATION" });
    }
    await expect(assignTicket(db, actor(u.hr), t.code, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(assignTicket(db, actor(u.staff), "junk", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(assignTicket(db, actor(u.staff), t.code, { expectedVersion: 9 })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect((await loadTicketDetail(db, actor(u.req), t.code)).timeline).toHaveLength(1);
  });

  it("tells the page which buttons to show, and gives the names to assign only to a lead", async () => {
    const t = await raise("x");
    const of = async (who: User) => loadTicketDetail(db, actor(who), t.code);
    const none = { canPickUp: false, canStart: false, canResolve: false, canClose: false, assignees: [] };
    expect(await of(u.req)).toMatchObject(none);
    expect(await of(u.admin)).toMatchObject(none);
    expect(await of(u.staff)).toMatchObject({ ...none, canPickUp: true });
    await db.user.create({ data: { email: "member@x.test", name: "member", roles: ["REQUESTER"], groupId: u.staff.groupId } });
    expect((await of(u.lead)).assignees.map((a) => a.name)).toEqual(["lead", "staff", "staff2"]);
    await assignTicket(db, actor(u.staff), t.code, {});
    expect(await of(u.staff)).toMatchObject({ canPickUp: false, canStart: true, canResolve: true, assignees: [] });
    expect((await of(u.lead)).assignees.map((a) => a.name)).toEqual(["lead", "staff2"]);
    await changeStatus(db, actor(u.staff), t.code, { status: "RESOLVED" });
    expect(await of(u.staff)).toMatchObject(none);
    expect((await of(u.lead)).assignees).toEqual([]);
    expect(await of(u.req)).toMatchObject({ canClose: true });
  });
});
