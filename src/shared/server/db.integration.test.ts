import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database (integration)", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    db = createDb(url);
    await resetDb(db);
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  it("has the migrated tables", async () => {
    const rows = await db.$queryRaw<{ table_name: string }[]>`
      select table_name from information_schema.tables where table_schema = 'public'`;
    const names = rows.map((r) => r.table_name);
    expect(names).toEqual(expect.arrayContaining(["User", "Group", "_prisma_migrations"]));
  });

  it("creates a user with default role and active flag", async () => {
    const user = await db.user.create({ data: { email: "a@example.com", name: "A" } });
    expect(user.roles).toEqual(["REQUESTER"]);
    expect(user.active).toBe(true);
  });

  it("rejects a duplicate email", async () => {
    await db.user.create({ data: { email: "dup@example.com", name: "D1" } });
    await expect(db.user.create({ data: { email: "dup@example.com", name: "D2" } })).rejects.toThrow();
  });

  it("links manager, group and group lead", async () => {
    const lead = await db.user.create({ data: { email: "lead@example.com", name: "Lead", roles: ["LEAD", "RESOLVER"] } });
    const group = await db.group.create({ data: { name: "IT Help Desk", leadId: lead.id } });
    const member = await db.user.create({
      data: { email: "m@example.com", name: "M", managerId: lead.id, groupId: group.id },
    });
    const loaded = await db.group.findUniqueOrThrow({ where: { id: group.id }, include: { lead: true, members: true } });
    expect(loaded.lead?.email).toBe("lead@example.com");
    expect(loaded.members.map((u) => u.id)).toEqual([member.id]);
  });

  it("sets references to null when the manager is deleted", async () => {
    const boss = await db.user.create({ data: { email: "boss@example.com", name: "Boss" } });
    const rep = await db.user.create({ data: { email: "rep@example.com", name: "Rep", managerId: boss.id } });
    await db.user.delete({ where: { id: boss.id } });
    expect((await db.user.findUniqueOrThrow({ where: { id: rep.id } })).managerId).toBeNull();
  });

  it("rejects a group name that already exists", async () => {
    await db.group.create({ data: { name: "DevOps" } });
    await expect(db.group.create({ data: { name: "DevOps" } })).rejects.toThrow();
  });
});

describe.skipIf(!url)("database client (integration)", () => {
  // Found by the end-to-end test: "Pick up" answered 500, "Unable to start a transaction in the given time".
  it("waits for a busy database instead of failing a change after 2 seconds", async () => {
    const db = createDb(url, { max: 1 }); // one connection, so the second transaction has to wait
    try {
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      const slow = db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        holding();
        await tx.$executeRaw`SELECT pg_sleep(3)`;
      });
      await held;
      await expect(db.$transaction(async (tx) => tx.$queryRaw<{ n: number }[]>`SELECT 2 AS n`)).resolves.toEqual([{ n: 2 }]);
      await slow;
    } finally {
      await db.$disconnect();
    }
  }, 20000);
});

describe.skipIf(!url)("getDb with two copies of the generated client (integration)", () => {
  // A built app bundles pages and API routes apart: each has its own PrismaClient class, and they share globalThis.
  // Found by the end-to-end test: "Cannot use a pool after calling end on the pool".
  it("never closes the client that another copy is using, and keeps one client per copy", async () => {
    vi.stubEnv("DATABASE_URL", url!);
    vi.resetModules();
    const pages = await import("@/shared/server/db");
    const inPages = pages.getDb();
    vi.resetModules();
    const routes = await import("@/shared/server/db");
    const inRoutes = routes.getDb();
    try {
      expect(inRoutes === inPages).toBe(false);
      await expect(inPages.$queryRaw`SELECT 1 AS n`).resolves.toEqual([{ n: 1 }]);
      await expect(inRoutes.$queryRaw`SELECT 2 AS n`).resolves.toEqual([{ n: 2 }]);
      expect(pages.getDb() === inPages).toBe(true);
      expect(routes.getDb() === inRoutes).toBe(true);
      await expect(inRoutes.$queryRaw`SELECT 3 AS n`).resolves.toEqual([{ n: 3 }]);
    } finally {
      await inPages.$disconnect();
      await inRoutes.$disconnect();
      vi.unstubAllEnvs();
    }
  });
});
