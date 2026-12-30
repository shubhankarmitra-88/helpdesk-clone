import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
const listCatalog = vi.fn();
vi.mock("@/features/catalog/server/service", () => ({ listCatalog: (...a: unknown[]) => listCatalog(...a) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));

const { GET } = await import("@/app/api/catalog/route");
const call = () => GET(new Request("http://localhost/api/catalog"), undefined);
const requester = { id: "u", email: "a@x.test", name: "A", roles: ["REQUESTER"], groupId: null };

beforeEach(() => {
  getCurrentUser.mockReset();
  listCatalog.mockReset();
});

describe("GET /api/catalog", () => {
  it("is 401 when signed out, and does not touch the database", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    expect(listCatalog).not.toHaveBeenCalled();
  });

  it("is 403 for a user who may not raise requests", async () => {
    getCurrentUser.mockResolvedValue({ ...requester, roles: ["RESOLVER"] });
    expect((await call()).status).toBe(403);
    expect(listCatalog).not.toHaveBeenCalled();
  });

  it("returns { categories } for a requester, from the service, with a short private cache", async () => {
    getCurrentUser.mockResolvedValue(requester);
    listCatalog.mockResolvedValue([{ key: "hardware" }]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ categories: [{ key: "hardware" }] });
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect(listCatalog).toHaveBeenCalledWith({ marker: "db" });
  });

  it("answers 500 without details when the service fails", async () => {
    getCurrentUser.mockResolvedValue(requester);
    listCatalog.mockRejectedValue(new Error("connect ECONNREFUSED password=hunter2"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});
