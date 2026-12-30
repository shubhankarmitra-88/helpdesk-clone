import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));

const { GET } = await import("@/app/api/me/route");
const call = () => GET(new Request("http://localhost/api/me"), undefined);

beforeEach(() => {
  getCurrentUser.mockReset();
});

describe("GET /api/me", () => {
  it("returns the signed-in user's id, name, email, roles and group", async () => {
    getCurrentUser.mockResolvedValue({ id: "u-1", email: "a@digit88.com", name: "A", roles: ["REQUESTER", "APPROVER"], groupId: "g-1" });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "u-1", email: "a@digit88.com", name: "A", roles: ["REQUESTER", "APPROVER"], groupId: "g-1" });
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns only those fields, even if the user object has more", async () => {
    getCurrentUser.mockResolvedValue({ id: "u-1", email: "a@digit88.com", name: "A", roles: [], groupId: null, passwordHash: "x", managerId: "m" });
    expect(Object.keys(await (await call()).json()).sort()).toEqual(["email", "groupId", "id", "name", "roles"]);
  });

  it("is 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });
});
