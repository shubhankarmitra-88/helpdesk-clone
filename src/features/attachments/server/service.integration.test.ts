import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient, User } from "@/generated/prisma/client";
import { seedCatalog } from "@/features/catalog/server/seed";
import type { PolicyUser } from "@/shared/auth/policy";
import { createDb } from "@/shared/server/db";
import { createLocalStorage } from "@/shared/server/storage";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { addAttachment, listAttachments, readAttachment, removeAttachment } = await import("@/features/attachments/server/service");
const { createTicket } = await import("@/features/tickets/server/service");
const { withdrawTicket } = await import("@/features/tickets/server/edit");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("attachments (integration)", () => {
  let db: PrismaClient;
  let dir: string;
  let u: Record<"req" | "staff" | "hr" | "admin" | "outsider", User>;
  const actor = (x: User): PolicyUser => ({ id: x.id, roles: x.roles, groupId: x.groupId, active: x.active });
  const storage = () => createLocalStorage(dir);
  const text = (s: string) => new TextEncoder().encode(s);
  const add = (who: User, code: string, name = "a.txt", body = "hello") => addAttachment(db, storage(), actor(who), code, { name, bytes: text(body) });

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
    dir = await mkdtemp(join(tmpdir(), "helpdesk-att-"));
    const itGroup = await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } });
    const hrGroup = await db.group.findUniqueOrThrow({ where: { name: "HR" } });
    const make = (name: string, roles: User["roles"], extra: Record<string, unknown> = {}) => db.user.create({ data: { email: `${name}@x.test`, name, roles, ...extra } });
    u = {
      req: await make("req", ["REQUESTER"]),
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
  const raise = async () => (await createTicket(db, actor(u.req), { categoryKey: "vpn", subCategoryKey: "wifi", title: "t", description: "d" })).ticket.code;

  it("stores a file and gives it back, with names only", async () => {
    const code = await raise();
    const made = await add(u.req, code);
    expect(made).toMatchObject({ name: "a.txt", size: 5, addedBy: { name: "req" }, canRemove: true });
    const file = await readAttachment(db, storage(), actor(u.staff), code, made.id);
    expect(file).toMatchObject({ name: "a.txt", mime: "text/plain" });
    expect(new TextDecoder().decode(file.bytes)).toBe("hello");
    const list = await listAttachments(db, actor(u.staff), code);
    expect(list).toHaveLength(1);
    expect(list[0]!.canRemove).toBe(false);
    for (const secret of [u.req.id, "@x.test", dir]) expect(JSON.stringify(list)).not.toContain(secret);
  });

  it("hides the request and its files from people who may not see it", async () => {
    const code = await raise();
    const made = await add(u.req, code);
    for (const who of [u.outsider, u.hr]) {
      await expect(listAttachments(db, actor(who), code)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(readAttachment(db, storage(), actor(who), code, made.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(add(who, code)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(removeAttachment(db, actor(who), code, made.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    await expect(add(u.admin, code)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await readdir(dir)).toHaveLength(1); // a refused upload writes nothing
  });

  it("does not find a file through another request", async () => {
    const code = await raise();
    const other = await raise();
    const made = await add(u.req, code);
    await expect(readAttachment(db, storage(), actor(u.req), other, made.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(readAttachment(db, storage(), actor(u.req), code, "junk")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(removeAttachment(db, actor(u.req), other, made.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("lets only the person who added a file remove it, and keeps the row", async () => {
    const code = await raise();
    const made = await add(u.req, code);
    await expect(removeAttachment(db, actor(u.staff), code, made.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await removeAttachment(db, actor(u.req), code, made.id);
    expect(await listAttachments(db, actor(u.req), code)).toEqual([]);
    await expect(readAttachment(db, storage(), actor(u.req), code, made.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(await db.attachment.count()).toBe(1);
  });

  it("allows 10 files at most, also when they arrive together", async () => {
    const code = await raise();
    for (let i = 0; i < 8; i++) await add(u.req, code, `${i}.txt`);
    const results = await Promise.allSettled([add(u.req, code), add(u.req, code), add(u.req, code), add(u.req, code)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "INVALID_STATE" });
    expect(await db.attachment.count()).toBe(10);
    expect(await readdir(dir)).toHaveLength(10); // no file is left behind
  });

  it("takes no new files and removes none once the request is finished", async () => {
    const code = await raise();
    const made = await add(u.req, code);
    await withdrawTicket(db, actor(u.req), code, {});
    await expect(add(u.req, code)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(removeAttachment(db, actor(u.req), code, made.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await listAttachments(db, actor(u.req), code))[0]!.canRemove).toBe(false);
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });
});
