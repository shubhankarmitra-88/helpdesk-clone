import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { findOrCreateUserForLogin } from "@/shared/auth/users";

const row = { id: "u-1", email: "race@digit88.com", name: "R", roles: ["REQUESTER"], active: true };
const fakeDb = (findFirst: ReturnType<typeof vi.fn>, create: ReturnType<typeof vi.fn>) => ({ user: { findFirst, create } }) as unknown as PrismaClient;
const uniqueViolation = () => Object.assign(new Error("Unique constraint failed"), { code: "P2002" });

describe("findOrCreateUserForLogin (collision handling)", () => {
  it("returns the row another request created first, instead of failing", async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(row);
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    const result = await findOrCreateUserForLogin(fakeDb(findFirst, create), { email: "race@digit88.com", name: "R" });
    expect(result).toEqual({ status: "ok", user: row, created: false });
    expect(findFirst).toHaveBeenCalledTimes(2);
  });

  it("still reports a deactivated user after losing the race", async () => {
    const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ ...row, active: false });
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    expect(await findOrCreateUserForLogin(fakeDb(findFirst, create), { email: "race@digit88.com", name: "R" })).toEqual({ status: "inactive" });
  });

  it("rethrows any other database error", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const create = vi.fn().mockRejectedValue(Object.assign(new Error("connection lost"), { code: "P1001" }));
    await expect(findOrCreateUserForLogin(fakeDb(findFirst, create), { email: "a@digit88.com", name: "A" })).rejects.toThrow("connection lost");
  });

  it("throws if the row is still missing after a collision (should never happen)", async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const create = vi.fn().mockRejectedValue(uniqueViolation());
    await expect(findOrCreateUserForLogin(fakeDb(findFirst, create), { email: "a@digit88.com", name: "A" })).rejects.toThrow(/lookup failed/);
  });

  it("does not call create when the user already exists", async () => {
    const findFirst = vi.fn().mockResolvedValue(row);
    const create = vi.fn();
    await findOrCreateUserForLogin(fakeDb(findFirst, create), { email: "RACE@digit88.com", name: "R" });
    expect(create).not.toHaveBeenCalled();
    expect(findFirst).toHaveBeenCalledWith({ where: { email: { equals: "race@digit88.com", mode: "insensitive" } } });
  });
});
