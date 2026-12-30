import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { decide } from "@/features/approvals/server/service";
import type { PolicyUser } from "@/shared/auth/policy";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { editTicket, withdrawTicket } = await import("@/features/tickets/server/edit");
const { createTicket } = await import("@/features/tickets/server/service");
const { loadTicketDetail } = await import("@/features/tickets/server/detail");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("editTicket and withdrawTicket (integration)", () => {
  let db: PrismaClient;
  let u: Record<"mgr" | "req" | "outsider", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    const mgr = await make("mgr", ["APPROVER", "REQUESTER"]);
    u = { mgr, req: await make("req", ["REQUESTER"], { managerId: mgr.id }), outsider: await make("outsider", ["REQUESTER"]) };
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const raise = async () =>
    (await createTicket(db, actor(u.req), { categoryKey: "hardware", subCategoryKey: "laptop", title: "Old title", description: "abc", priority: "HIGH", extra: { justification: "Why" } })).ticket;
  const body = (over: Record<string, unknown> = {}) => ({ title: "New title", description: "abcdef", extra: { justification: "Why", urgency: "expedited" }, ...over });
  const history = async (code: string) => (await loadTicketDetail(db, actor(u.req), code)).timeline;

  it("saves the changes, raises the version and records them; priority and type stay", async () => {
    const t = await raise();
    const saved = await editTicket(db, actor(u.req), t.code, body({ expectedVersion: 1 }));
    expect(saved).toMatchObject({ title: "New title", description: "abcdef", extra: { justification: "Why", urgency: "expedited" }, version: 2, priority: "HIGH", status: "WAITING_FOR_APPROVAL" });
    const last = (await history(t.code)).at(-1)!;
    expect(last).toMatchObject({ type: "EDITED", changed: ["Urgency"] });
    expect(last.changes).toEqual([{ field: "title", from: "Old title", to: "New title" }, { field: "description", from: "3 chars", to: "6 chars" }]);
  });

  it("writes nothing when nothing changed", async () => {
    const t = await raise();
    const saved = await editTicket(db, actor(u.req), t.code, { title: " Old title ", description: "abc", extra: { justification: "Why", urgency: "standard" } });
    expect(saved.version).toBe(1);
    expect(await history(t.code)).toHaveLength(1);
  });

  it("sends a returned request back to the approver", async () => {
    const t = await raise();
    await decide(db, actor(u.mgr), t.code, "request_changes", { reason: "Which model?" });
    expect(await editTicket(db, actor(u.req), t.code, body())).toMatchObject({ status: "WAITING_FOR_APPROVAL", title: "New title" });
  });

  it("checks the input like a new request and writes nothing", async () => {
    const t = await raise();
    await expect(editTicket(db, actor(u.req), t.code, { title: " ", description: 5, extra: { nope: "x" }, priority: "LOW" })).rejects.toMatchObject({
      code: "VALIDATION",
      fields: { title: ["is required"], description: ["must be text"], "extra.justification": ["is required"], "extra.nope": expect.any(Array), priority: expect.any(Array) },
    });
    await expect(editTicket(db, actor(u.req), t.code, body({ expectedVersion: "1" }))).rejects.toMatchObject({ code: "VALIDATION" });
    expect(await history(t.code)).toHaveLength(1);
  });

  it("refuses an old page, a stranger, and a closed request", async () => {
    const t = await raise();
    await editTicket(db, actor(u.req), t.code, body({ expectedVersion: 1 }));
    await expect(editTicket(db, actor(u.req), t.code, body({ title: "x", expectedVersion: 1 }))).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    await expect(editTicket(db, actor(u.outsider), t.code, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(withdrawTicket(db, actor(u.outsider), t.code, {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(editTicket(db, actor(u.req), "junk", {})).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(editTicket(db, actor(u.mgr), t.code, {})).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("withdraws once; after that nothing can change", async () => {
    const t = await raise();
    expect(await withdrawTicket(db, actor(u.req), t.code, {})).toMatchObject({ status: "WITHDRAWN" });
    await expect(withdrawTicket(db, actor(u.req), t.code, {})).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(editTicket(db, actor(u.req), t.code, body())).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(withdrawTicket(db, actor(u.req), t.code, { reason: "x" })).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("offers no withdraw for a resolved request", async () => {
    const t = await raise();
    await db.ticket.update({ where: { code: t.code }, data: { status: "RESOLVED" } });
    expect(await loadTicketDetail(db, actor(u.req), t.code)).toMatchObject({ canEdit: false, canWithdraw: false });
  });

  it("tells the page what the viewer may do", async () => {
    const t = await raise();
    const of = async (x: User) => loadTicketDetail(db, actor(x), t.code);
    expect(await of(u.req)).toMatchObject({ canEdit: true, canWithdraw: true });
    expect((await of(u.req)).fieldDefs.map((f) => f.key)).toEqual(["itemName", "justification", "urgency"]);
    expect(await of(u.mgr)).toMatchObject({ canEdit: false, canWithdraw: false });
    await withdrawTicket(db, actor(u.req), t.code, {});
    expect(await of(u.req)).toMatchObject({ canEdit: false, canWithdraw: false });
  });
});
