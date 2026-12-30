import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { CATALOG } from "@/features/catalog/server/catalog-data";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;
const SUBS = CATALOG.reduce((n, c) => n + c.subCategories.length, 0);

describe.skipIf(!url)("seedCatalog (integration)", () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  it("creates all categories, sub-categories and the two groups they need", async () => {
    const summary = await seedCatalog(db);
    expect(summary).toEqual({ categories: 7, subCategories: SUBS, createdCategories: 7, createdSubCategories: SUBS });
    expect(SUBS).toBe(28);
    expect(await db.category.count()).toBe(7);
    expect(await db.subCategory.count()).toBe(28);
    expect((await db.group.findMany({ orderBy: { name: "asc" } })).map((g) => g.name)).toEqual(["HR", "IT Help Desk"]);
  });

  it("routes each category to the right group and stores the approval flag", async () => {
    await seedCatalog(db);
    const rows = await db.category.findMany({ include: { group: true }, orderBy: { position: "asc" } });
    expect(rows.map((r) => [r.key, r.group.name, r.needsApproval])).toEqual([
      ["hardware", "IT Help Desk", true], ["software", "IT Help Desk", true], ["access", "IT Help Desk", true],
      ["vpn", "IT Help Desk", false], ["troubleshoot", "IT Help Desk", false], ["account", "IT Help Desk", false],
      ["other", "HR", false],
    ]);
  });

  it("stores the field schema exactly as in the data", async () => {
    await seedCatalog(db);
    for (const c of CATALOG) {
      const row = await db.category.findUniqueOrThrow({ where: { key: c.key } });
      expect(row.fieldSchema).toEqual(JSON.parse(JSON.stringify(c.fields)));
    }
  });

  it("numbers the sub-categories 1, 2, 3... in the order of the data", async () => {
    await seedCatalog(db);
    const subs = await db.subCategory.findMany({ where: { category: { key: "hardware" } }, orderBy: { position: "asc" } });
    expect(subs.map((s) => [s.position, s.key])).toEqual([[1, "headset"], [2, "keyboard-mouse"], [3, "laptop"], [4, "monitor"], [5, "other-peripheral"]]);
    const cats = await db.category.findMany({ orderBy: { position: "asc" } });
    expect(cats.map((c) => c.position)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("is idempotent: a second run keeps the same rows and ids and creates nothing", async () => {
    await seedCatalog(db);
    const before = (await db.category.findMany({ orderBy: { key: "asc" } })).map((c) => c.id);
    const subsBefore = (await db.subCategory.findMany({ orderBy: [{ categoryId: "asc" }, { key: "asc" }] })).map((s) => s.id);
    const again = await seedCatalog(db);
    expect(again).toMatchObject({ createdCategories: 0, createdSubCategories: 0 });
    expect((await db.category.findMany({ orderBy: { key: "asc" } })).map((c) => c.id)).toEqual(before);
    expect((await db.subCategory.findMany({ orderBy: [{ categoryId: "asc" }, { key: "asc" }] })).map((s) => s.id)).toEqual(subsBefore);
  });

  it("never overwrites what an admin changed, but adds what is missing", async () => {
    await seedCatalog(db);
    await db.category.update({ where: { key: "hardware" }, data: { name: "Equipment", needsApproval: false, active: false, position: 99 } });
    const removed = await db.subCategory.findFirstOrThrow({ where: { key: "headset" } });
    await db.subCategory.delete({ where: { id: removed.id } });
    await db.subCategory.update({ where: { id: (await db.subCategory.findFirstOrThrow({ where: { key: "laptop", category: { key: "hardware" } } })).id }, data: { name: "Notebook", active: false } });

    const again = await seedCatalog(db);
    expect(again.createdSubCategories).toBe(1);
    expect(await db.category.findUniqueOrThrow({ where: { key: "hardware" } })).toMatchObject({ name: "Equipment", needsApproval: false, active: false, position: 99 });
    expect(await db.subCategory.findFirstOrThrow({ where: { key: "laptop", category: { key: "hardware" } } })).toMatchObject({ name: "Notebook", active: false });
    expect(await db.subCategory.count({ where: { key: "headset" } })).toBe(1); // came back
  });

  it("with overwrite, resets everything to the data", async () => {
    await seedCatalog(db);
    await db.category.update({ where: { key: "hardware" }, data: { name: "Equipment", needsApproval: false, active: false, position: 99, fieldSchema: [] } });
    await db.subCategory.updateMany({ where: { key: "laptop" }, data: { name: "Notebook", active: false } });
    await seedCatalog(db, { overwrite: true });
    const hw = await db.category.findUniqueOrThrow({ where: { key: "hardware" } });
    expect(hw).toMatchObject({ name: "Hardware Request", needsApproval: true, active: true, position: 1 });
    expect(hw.fieldSchema).toEqual(JSON.parse(JSON.stringify(CATALOG[0].fields)));
    expect(await db.subCategory.findFirstOrThrow({ where: { key: "laptop", category: { key: "hardware" } } })).toMatchObject({ name: "Laptop", active: true });
  });

  it("leaves an existing group, and its lead, alone", async () => {
    const lead = await db.user.create({ data: { email: "lead@x.test", name: "Lead" } });
    const it = await db.group.create({ data: { name: "IT Help Desk", leadId: lead.id } });
    await seedCatalog(db);
    expect(await db.group.findUniqueOrThrow({ where: { name: "IT Help Desk" } })).toMatchObject({ id: it.id, leadId: lead.id });
    expect(await db.group.count()).toBe(2);
  });

  it("creates no users (it is safe for production, unlike the demo seed)", async () => {
    await seedCatalog(db);
    expect(await db.user.count()).toBe(0);
  });

  it("rolls everything back when one category is invalid", async () => {
    const broken = [CATALOG[0], { ...CATALOG[1], fields: [{ key: "Bad Key", label: "x", type: "text", required: false, maxLength: 5 }] as never }];
    await expect(seedCatalog(db, { catalog: broken })).rejects.toThrow(/software/);
    expect(await db.category.count()).toBe(0);
    expect(await db.subCategory.count()).toBe(0);
    expect(await db.group.count()).toBe(0);
  });

  it("rolls back writes that already happened when a later write fails", async () => {
    // A leftover category already uses the name of the second one, so creating "software" fails
    // AFTER "hardware" was created. Nothing from this run may stay.
    const group = await db.group.create({ data: { name: "IT Help Desk" } });
    await db.category.create({ data: { key: "legacy", name: "Software / License Request", icon: "x", position: 50, needsApproval: false, fieldSchema: [], groupId: group.id } });
    await expect(seedCatalog(db)).rejects.toThrow();
    expect((await db.category.findMany()).map((c) => c.key)).toEqual(["legacy"]);
    expect(await db.subCategory.count()).toBe(0);
    expect(await db.group.count()).toBe(1); // HR was not left behind
  });

  it("rejects two categories with the same name (different keys) before writing", async () => {
    await expect(seedCatalog(db, { catalog: [CATALOG[0], { ...CATALOG[1], name: CATALOG[0].name }] })).rejects.toThrow(/Duplicate category name/);
    expect(await db.category.count()).toBe(0);
  });

  it("rejects duplicate keys in the given catalog before writing", async () => {
    await expect(seedCatalog(db, { catalog: [CATALOG[0], CATALOG[0]] })).rejects.toThrow(/duplicate/i);
    expect(await db.category.count()).toBe(0);
  });
});
