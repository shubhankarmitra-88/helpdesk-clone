import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createDb } from "@/server/db";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database (integration)", () => {
  let db: PrismaClient;

  beforeAll(async () => {
    db = createDb(url);
    await db.user.deleteMany();
    await db.group.deleteMany();
  });
  afterAll(async () => {
    await db.user.deleteMany();
    await db.group.deleteMany();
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
