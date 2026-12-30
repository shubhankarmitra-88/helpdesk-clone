import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const listApprovals = vi.fn();
vi.mock("@/features/approvals/server/service", () => ({ listApprovals: (...a: unknown[]) => listApprovals(...a) }));

const routes = await import("@/app/api/approvals/route");
const approver = { id: "u-2", email: "m@x.test", name: "M", roles: ["APPROVER", "REQUESTER"], groupId: null };
const get = (qs = "") => routes.GET(new Request(`http://localhost/api/approvals${qs}`), undefined);

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(approver);
  listApprovals.mockReset().mockResolvedValue({ items: [], nextCursor: null });
});

describe("GET /api/approvals", () => {
  it("is the only method", () => {
    expect(Object.keys(routes).sort()).toEqual(["GET"]);
  });

  it("is 401 when signed out and 403 for someone who cannot approve", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ ...approver, roles: ["REQUESTER"] });
    expect((await get()).status).toBe(403);
    expect(listApprovals).not.toHaveBeenCalled();
  });

  it("calls the service with the parsed query and returns { items, nextCursor } without caching", async () => {
    listApprovals.mockResolvedValue({ items: [{ code: "TN-000001" }], nextCursor: "abc" });
    const res = await get("?category=hardware&priority=HIGH&limit=5");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [{ code: "TN-000001" }], nextCursor: "abc" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(listApprovals).toHaveBeenCalledWith({ marker: "db" }, approver, { categoryKey: "hardware", priority: "HIGH", limit: 5 });
  });

  it("uses the defaults with no query string", async () => {
    await get();
    expect(listApprovals.mock.calls[0][2]).toEqual({ limit: 20 });
  });

  it("refuses a status filter and other bad parameters with 400 (the inbox is always 'waiting for approval'); the service is not called", async () => {
    const res = await get("?status=DONE&limit=0&typo=1");
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).error.fields).sort()).toEqual(["limit", "status", "typo"]);
    expect(listApprovals).not.toHaveBeenCalled();
  });

  it("does not crash on query names that are JavaScript internals", async () => {
    expect((await get("?__proto__=1&constructor=2")).status).toBe(400);
  });
});
