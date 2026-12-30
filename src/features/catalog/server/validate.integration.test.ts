import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { resetDb } from "@/shared/testing/reset-db";

vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }));
const { listCatalog } = await import("@/features/catalog/server/service");
const { validateExtra } = await import("@/features/catalog/server/validate");

// The whole chain on a real database: stored JSON -> service -> validator.
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("validateExtra with the catalog stored in the database (integration)", () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await resetDb(db);
    await seedCatalog(db);
  });
  afterAll(async () => {
    await resetDb(db);
    await db.$disconnect();
  });

  const fieldsFor = async (key: string) => {
    const category = (await listCatalog(db)).find((c) => c.key === key);
    if (!category) throw new Error(`category ${key} not in the catalog`);
    return category.fields;
  };

  it("accepts a valid request for every category, with the definitions read back from the database", async () => {
    const samples: Record<string, Record<string, unknown>> = {
      hardware: { itemName: "MacBook Pro", justification: "Runs AI tools smoothly", urgency: "standard" },
      software: { software: "Figma", licenseType: "team", why: "Design reviews" },
      access: { system: "GitHub", accessLevel: "read-write", justification: "New project" },
      vpn: {},
      troubleshoot: {},
      account: {},
      other: {},
    };
    for (const [key, sample] of Object.entries(samples)) {
      expect(validateExtra(await fieldsFor(key), sample), key).toEqual(sample);
    }
  });

  it("applies the stored default and trims, exactly as the reference form does", async () => {
    const out = validateExtra(await fieldsFor("hardware"), { justification: "  needs it  " });
    expect(out).toEqual({ justification: "needs it", urgency: "standard" });
  });

  it("rejects what the stored definitions forbid", async () => {
    const hardware = await fieldsFor("hardware");
    let error: AppError | undefined;
    try {
      validateExtra(hardware, { justification: "", urgency: "asap", itemName: "x".repeat(121), color: "red" });
    } catch (e) {
      error = e as AppError;
    }
    expect(error).toBeInstanceOf(AppError);
    expect(Object.keys(error!.fields!).sort()).toEqual(["extra.color", "extra.itemName", "extra.justification", "extra.urgency"]);
  });

  it("follows an admin's change in the database: a field made optional is no longer required", async () => {
    await db.category.update({
      where: { key: "software" },
      data: { fieldSchema: [{ key: "why", label: "Why do you need it?", type: "textarea", required: false, maxLength: 50 }] },
    });
    const fields = await fieldsFor("software");
    expect(validateExtra(fields, {})).toEqual({});
    expect(() => validateExtra(fields, { why: "x".repeat(51) })).toThrow(AppError);
  });
});
