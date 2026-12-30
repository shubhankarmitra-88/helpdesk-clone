import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createDb } from "@/shared/server/db";
import { DEMO_GROUPS, DEMO_USERS } from "@/shared/seed/demo-data";
import { seedDemoData } from "@/shared/seed/seed";
import { resetDb } from "@/shared/testing/reset-db";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("seedDemoData (integration)", () => {
  let db: PrismaClient;

  const clean = async () => {
    await resetDb(db);
  };

  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await db.$disconnect();
  });

  it("creates every demo group and user on an empty database", async () => {
    const summary = await seedDemoData(db);
    expect(summary).toEqual({ groups: DEMO_GROUPS.length, users: DEMO_USERS.length });
    expect(await db.group.count()).toBe(DEMO_GROUPS.length);
    expect(await db.user.count()).toBe(DEMO_USERS.length);
  });

  it("is idempotent: a second run keeps the same rows and ids", async () => {
    await seedDemoData(db);
    const before = (await db.user.findMany({ orderBy: { email: "asc" } })).map((u) => u.id);
    await seedDemoData(db);
    const after = (await db.user.findMany({ orderBy: { email: "asc" } })).map((u) => u.id);
    expect(after).toEqual(before);
    expect(await db.user.count()).toBe(DEMO_USERS.length);
    expect(await db.group.count()).toBe(DEMO_GROUPS.length);
  });

  it("links managers: requesters report to Maya, Maya to Victor", async () => {
    await seedDemoData(db);
    const rita = await db.user.findUniqueOrThrow({ where: { email: "rita.requester@helpdesk.test" }, include: { manager: { include: { manager: true } } } });
    expect(rita.manager?.email).toBe("maya.manager@helpdesk.test");
    expect(rita.manager?.manager?.email).toBe("victor.vp@helpdesk.test");
    expect(rita.manager?.roles).toContain("APPROVER");
  });

  it("links every group to its lead and members", async () => {
    await seedDemoData(db);
    for (const g of DEMO_GROUPS) {
      const group = await db.group.findUniqueOrThrow({ where: { name: g.name }, include: { lead: true, members: true } });
      expect(group.lead?.email).toBe(g.lead);
      expect(group.members.map((m) => m.email)).toContain(g.lead);
      expect(group.members.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("stores roles as listed, with REQUESTER on every user", async () => {
    await seedDemoData(db);
    for (const u of DEMO_USERS) {
      const row = await db.user.findUniqueOrThrow({ where: { email: u.email } });
      expect([...row.roles].sort()).toEqual([...u.roles].sort());
      expect(row.active).toBe(true);
    }
    const alice = await db.user.findUniqueOrThrow({ where: { email: "alice.admin@helpdesk.test" } });
    expect(alice.roles).toContain("ADMIN");
  });

  it("repairs a demo user that was changed by hand", async () => {
    await seedDemoData(db);
    await db.user.update({ where: { email: "ira.it@helpdesk.test" }, data: { roles: ["ADMIN"], active: false, managerId: null, groupId: null } });
    await seedDemoData(db);
    const ira = await db.user.findUniqueOrThrow({ where: { email: "ira.it@helpdesk.test" }, include: { manager: true, group: true } });
    expect(ira.roles).toEqual(["RESOLVER", "REQUESTER"]);
    expect(ira.active).toBe(true);
    expect(ira.manager?.email).toBe("ivan.lead@helpdesk.test");
    expect(ira.group?.name).toBe("IT Help Desk");
  });

  it("never deletes or changes records that are not demo data", async () => {
    const real = await db.user.create({ data: { email: "real.person@company.com", name: "Real Person", roles: ["ADMIN"] } });
    const realGroup = await db.group.create({ data: { name: "Real Team" } });
    await seedDemoData(db);
    await seedDemoData(db);
    expect(await db.user.findUniqueOrThrow({ where: { id: real.id } })).toMatchObject({ email: "real.person@company.com", roles: ["ADMIN"] });
    expect(await db.group.findUniqueOrThrow({ where: { id: realGroup.id } })).toMatchObject({ name: "Real Team" });
    expect(await db.user.count()).toBe(DEMO_USERS.length + 1);
  });

  it("rolls back everything if a step fails", async () => {
    const broken = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === "$transaction") {
          return (fn: (tx: PrismaClient) => Promise<unknown>) =>
            target.$transaction(async (tx) => {
              const failing = new Proxy(tx, {
                get(t, p, r) {
                  if (p === "group") {
                    return new Proxy(t.group, {
                      get(gt, gp, gr) {
                        if (gp === "update") return async () => { throw new Error("injected failure at the lead step"); };
                        return Reflect.get(gt, gp, gr);
                      },
                    });
                  }
                  return Reflect.get(t, p, r);
                },
              });
              return fn(failing as unknown as PrismaClient);
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    }) as PrismaClient;

    await expect(seedDemoData(broken)).rejects.toThrow(/injected failure/);
    expect(await db.user.count()).toBe(0);
    expect(await db.group.count()).toBe(0);
  });
});
