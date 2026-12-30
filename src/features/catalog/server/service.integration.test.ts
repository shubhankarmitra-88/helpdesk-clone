import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { CATALOG } from "@/features/catalog/server/catalog-data";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
vi.mock("@/shared/server/log", () => ({ getLogger: () => log }));
const { listCatalog } = await import("@/features/catalog/server/service");

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("listCatalog (integration)", () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    log.error.mockClear();
    await resetDb(db);
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  it("returns nothing for an empty database", async () => {
    expect(await listCatalog(db)).toEqual([]);
  });

  it("returns the seven categories in display order with sub-categories and fields", async () => {
    await seedCatalog(db);
    const list = await listCatalog(db);
    expect(list.map((c) => c.key)).toEqual(CATALOG.map((c) => c.key));
    const hardware = list[0];
    expect(hardware).toMatchObject({ key: "hardware", name: "Hardware Request", needsApproval: true });
    expect(hardware.subCategories.map((s) => s.name)).toEqual(["Headset", "Keyboard / Mouse", "Laptop", "Monitor", "Other Peripheral"]);
    expect(hardware.fields.map((f) => f.key)).toEqual(["itemName", "justification", "urgency"]);
    expect(list[6]).toMatchObject({ key: "other", subCategories: [], fields: [], needsApproval: false });
  });

  it("exposes only what the form needs: no ids of groups, no internal columns", async () => {
    await seedCatalog(db);
    const [first] = await listCatalog(db);
    expect(Object.keys(first).sort()).toEqual(["fields", "icon", "key", "name", "needsApproval", "subCategories"]);
    expect(Object.keys(first.subCategories[0]).sort()).toEqual(["key", "name"]);
  });

  it("hides inactive categories and inactive sub-categories", async () => {
    await seedCatalog(db);
    await db.category.update({ where: { key: "vpn" }, data: { active: false } });
    await db.subCategory.updateMany({ where: { key: "laptop", category: { key: "hardware" } }, data: { active: false } });
    const list = await listCatalog(db);
    expect(list.map((c) => c.key)).not.toContain("vpn");
    expect(list.find((c) => c.key === "hardware")!.subCategories.map((s) => s.key)).not.toContain("laptop");
  });

  it("orders by position, not by name or creation", async () => {
    await seedCatalog(db);
    await db.category.update({ where: { key: "other" }, data: { position: 0 } });
    expect((await listCatalog(db))[0].key).toBe("other");
  });

  it("skips a category whose stored field schema is invalid, logs it, and still returns the rest", async () => {
    await seedCatalog(db);
    await db.category.update({ where: { key: "hardware" }, data: { fieldSchema: [{ key: "Bad Key" }] } });
    const list = await listCatalog(db);
    expect(list.map((c) => c.key)).not.toContain("hardware");
    expect(list).toHaveLength(6);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.error.mock.calls[0])).toContain("hardware");
  });
});
