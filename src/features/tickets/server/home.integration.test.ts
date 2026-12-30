import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { loadHome } = await import("@/features/tickets/server/home");
const { encodeCursor } = await import("@/features/tickets/server/cursor");

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("loadHome (integration)", () => {
  let db: PrismaClient;
  let req: User;
  let other: User;
  let staff: User;
  const actor = (u: User): PolicyUser => ({ id: u.id, roles: u.roles, groupId: u.groupId, active: u.active });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const group = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    req = await make("req", ["REQUESTER"]);
    other = await make("other", ["REQUESTER"]);
    staff = await make("staff", ["RESOLVER"], { groupId: group.id });
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const tickets = async (owner: User, n: number, extra: Record<string, unknown> = {}) => {
    const hw = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
    for (let i = 0; i < n; i++) {
      await db.ticket.create({
        data: { title: `T${String(i).padStart(2, "0")}`, description: "d", status: "PENDING_ASSIGNMENT", requesterId: owner.id, groupId: hw.groupId, categoryId: hw.id, createdAt: new Date(Date.UTC(2026, 11, 1, 10, i)), ...extra },
      });
    }
  };

  it("gives an empty page, zero cards and the request types to someone with no tickets", async () => {
    const data = await loadHome(db, actor(req), {});
    expect(data).toMatchObject({ tickets: [], total: 0, nextCursor: null, stats: { waitingForApproval: 0, beingWorked: 0, resolved: 0 }, state: { filters: {}, trail: [] } });
    expect(data.categories.map((c) => c.key)).toEqual(["hardware", "software", "access", "vpn", "troubleshoot", "account", "other"]);
    expect(data.categories[0]).toEqual({ key: "hardware", name: "Hardware Request", icon: "laptop" });
  });

  it("gives the first page of 20, the total, the cards and a cursor", async () => {
    await tickets(req, 25);
    await tickets(other, 3);
    const data = await loadHome(db, actor(req), {});
    expect(data.tickets).toHaveLength(20);
    expect(data.tickets[0].title).toBe("T24"); // newest first
    expect(data.total).toBe(25);
    expect(data.nextCursor).toEqual(expect.any(String));
    expect(data.stats).toEqual({ waitingForApproval: 0, beingWorked: 25, resolved: 0 });
  });

  it("gives page 2 from the cursor in the address, with the rest and no next cursor", async () => {
    await tickets(req, 25);
    const first = await loadHome(db, actor(req), {});
    const second = await loadHome(db, actor(req), { cursor: first.nextCursor! });
    expect(second.tickets.map((t) => t.title)).toEqual(["T04", "T03", "T02", "T01", "T00"]);
    expect(second.nextCursor).toBeNull();
    expect(second.total).toBe(25);
    expect(second.state.cursor).toBe(first.nextCursor);
  });

  it("applies the filters and the search from the address; the cards still count ALL my tickets", async () => {
    await tickets(req, 3);
    await tickets(req, 2, { status: "DONE", title: "Old one" });
    const data = await loadHome(db, actor(req), { status: "DONE", q: "old" });
    expect(data.tickets.map((t) => t.title)).toEqual(["Old one", "Old one"]);
    expect(data.total).toBe(2);
    expect(data.state.filters).toEqual({ status: "DONE", search: "old" });
    expect(data.stats).toEqual({ waitingForApproval: 0, beingWorked: 3, resolved: 2 });
  });

  it("drops filters that are not valid and shows the unfiltered list", async () => {
    await tickets(req, 2);
    const data = await loadHome(db, actor(req), { status: "nope", priority: "urgent", category: "Bad Key!" });
    expect(data.tickets).toHaveLength(2);
    expect(data.state.filters).toEqual({});
  });

  it("goes back to page 1 when the cursor in the address cannot be read (and forgets the trail)", async () => {
    await tickets(req, 3);
    const data = await loadHome(db, actor(req), { cursor: "abc", trail: "def", status: "PENDING_ASSIGNMENT" });
    expect(data.tickets).toHaveLength(3);
    expect(data.state).toEqual({ filters: { status: "PENDING_ASSIGNMENT" }, trail: [] });
  });

  it("does not hide other errors behind the page-1 fallback (only a cursor that cannot be read is forgiven)", async () => {
    await tickets(req, 2);
    const valid = encodeCursor({ createdAt: new Date(Date.UTC(2030, 0, 1)), id: "00000000-0000-4000-8000-000000000000" }); // passes the parser, so the database is asked
    const spy = vi.spyOn(db.ticket, "findMany").mockRejectedValueOnce(new Error("database is down"));
    try {
      await expect(loadHome(db, actor(req), { cursor: valid })).rejects.toThrow("database is down");
    } finally {
      spy.mockRestore();
    }
  });

  it("shows a page past the end as empty, with the real total (the address can outlive the data)", async () => {
    await tickets(req, 3);
    const beforeAll = encodeCursor({ createdAt: new Date(Date.UTC(2000, 0, 1)), id: "00000000-0000-4000-8000-000000000000" });
    const data = await loadHome(db, actor(req), { cursor: beforeAll });
    expect(data).toMatchObject({ tickets: [], total: 3, nextCursor: null });
    expect(data.state.cursor).toBe(beforeAll);
  });

  it("never shows the tickets of someone else", async () => {
    await tickets(other, 4);
    const data = await loadHome(db, actor(req), {});
    expect(data.tickets).toEqual([]);
    expect(data.stats).toEqual({ waitingForApproval: 0, beingWorked: 0, resolved: 0 });
  });

  it("refuses a person who cannot raise requests", async () => {
    await expect(loadHome(db, actor(staff), {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
