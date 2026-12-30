import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { loadActiveUser } from "@/shared/auth/active-user";
import { findOrCreateUserForLogin } from "@/shared/auth/users";
import { createDb } from "@/shared/server/db";
import { resetDb } from "@/shared/testing/reset-db";

// Runs only when TEST_DATABASE_URL points at a migrated database (see README / CI).
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("login users (integration)", () => {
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

  it("creates a REQUESTER on first sign-in, with a lowercase email", async () => {
    const result = await findOrCreateUserForLogin(db, { email: "  Jane.Doe@Digit88.com ", name: "Jane Doe" });
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.created).toBe(true);
    expect(result.user).toMatchObject({ email: "jane.doe@digit88.com", name: "Jane Doe", roles: ["REQUESTER"], active: true });
  });

  it("finds the same user on the next sign-in and does not change roles or name", async () => {
    const first = await findOrCreateUserForLogin(db, { email: "jane@digit88.com", name: "Jane" });
    await db.user.update({ where: { email: "jane@digit88.com" }, data: { roles: ["ADMIN", "REQUESTER"], name: "Jane (edited)" } });
    const second = await findOrCreateUserForLogin(db, { email: "JANE@digit88.com", name: "Different Name" });
    expect(second.status).toBe("ok");
    if (first.status !== "ok" || second.status !== "ok") return;
    expect(second.created).toBe(false);
    expect(second.user.id).toBe(first.user.id);
    expect(second.user.roles).toEqual(["ADMIN", "REQUESTER"]);
    expect(second.user.name).toBe("Jane (edited)");
    expect(await db.user.count()).toBe(1);
  });

  it("matches an older row that was stored with a mixed-case email", async () => {
    const legacy = await db.user.create({ data: { email: "Old.User@Digit88.com", name: "Old" } });
    const result = await findOrCreateUserForLogin(db, { email: "old.user@digit88.com", name: "Old" });
    expect(result.status === "ok" && result.user.id).toBe(legacy.id);
    expect(await db.user.count()).toBe(1);
  });

  it("refuses a deactivated user and does not create a second row", async () => {
    await db.user.create({ data: { email: "gone@digit88.com", name: "Gone", active: false } });
    expect(await findOrCreateUserForLogin(db, { email: "gone@digit88.com", name: "Gone" })).toEqual({ status: "inactive" });
    expect(await db.user.count()).toBe(1);
  });

  it("creates one row when the same person signs in from several connections at once", async () => {
    // Separate clients have separate connection pools, so the calls can really overlap.
    const clients = Array.from({ length: 6 }, () => createDb(url));
    try {
      const results = await Promise.all(clients.map((c) => findOrCreateUserForLogin(c, { email: "race@digit88.com", name: "Race" })));
      expect(results.every((r) => r.status === "ok")).toBe(true);
      expect(await db.user.count()).toBe(1);
      expect(new Set(results.map((r) => (r.status === "ok" ? r.user.id : ""))).size).toBe(1);
    } finally {
      await Promise.all(clients.map((c) => c.$disconnect()));
    }
  });
});

describe.skipIf(!url)("loadActiveUser (integration)", () => {
  let db: PrismaClient;
  beforeAll(() => {
    db = createDb(url);
  });
  beforeEach(async () => {
    await db.user.deleteMany();
  });
  afterAll(async () => {
    await db.user.deleteMany();
    await db.$disconnect();
  });

  it("returns the user with roles for an active id", async () => {
    const u = await db.user.create({ data: { email: "a@digit88.com", name: "A", roles: ["APPROVER", "REQUESTER"] } });
    expect(await loadActiveUser(db, u.id)).toEqual({ id: u.id, email: "a@digit88.com", name: "A", roles: ["APPROVER", "REQUESTER"], groupId: null });
  });

  it("returns null for a deactivated user, so a valid cookie stops working at once", async () => {
    const u = await db.user.create({ data: { email: "b@digit88.com", name: "B" } });
    await db.user.update({ where: { id: u.id }, data: { active: false } });
    expect(await loadActiveUser(db, u.id)).toBeNull();
  });

  it("returns null for an unknown, empty or missing id", async () => {
    expect(await loadActiveUser(db, "00000000-0000-0000-0000-000000000000")).toBeNull();
    expect(await loadActiveUser(db, "")).toBeNull();
    expect(await loadActiveUser(db, undefined)).toBeNull();
  });

  it("sees a role change on the very next call", async () => {
    const u = await db.user.create({ data: { email: "c@digit88.com", name: "C" } });
    await db.user.update({ where: { id: u.id }, data: { roles: ["ADMIN"] } });
    expect((await loadActiveUser(db, u.id))?.roles).toEqual(["ADMIN"]);
  });
});
