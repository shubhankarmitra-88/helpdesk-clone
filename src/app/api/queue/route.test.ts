import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const listQueue = vi.fn();
const assignTicket = vi.fn();
const changeStatus = vi.fn();
vi.mock("@/features/queue/server/service", () => ({ listQueue: (...a: unknown[]) => listQueue(...a) }));
vi.mock("@/features/queue/server/actions", () => ({ assignTicket: (...a: unknown[]) => assignTicket(...a), changeStatus: (...a: unknown[]) => changeStatus(...a) }));

const queue = await import("@/app/api/queue/route");
const assign = await import("@/app/api/tickets/[code]/assign/route");
const status = await import("@/app/api/tickets/[code]/status/route");
const staff = { id: "u-1", email: "s@x.test", name: "S", roles: ["RESOLVER"], groupId: "g" };
const get = (query = "", user: unknown = staff) => (getCurrentUser.mockResolvedValue(user), queue.GET(new Request(`http://localhost/api/queue${query}`), { params: Promise.resolve({}) } as never));
const post = (route: typeof assign | typeof status, body?: string) =>
  (route.POST as (r: Request, c: never) => Promise<Response>)(
    new Request("http://localhost/api/tickets/TN-000001/x", { method: "POST", headers: body === undefined ? {} : { "content-type": "application/json" }, body }),
    { params: Promise.resolve({ code: "TN-000001" }) } as never,
  );

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(staff);
  listQueue.mockReset().mockResolvedValue({ items: [], nextCursor: null });
  assignTicket.mockReset().mockResolvedValue({ code: "TN-000001" });
  changeStatus.mockReset().mockResolvedValue({ code: "TN-000001" });
});

describe("queue, assign and status routes", () => {
  it("are 401 when signed out", async () => {
    expect((await get("", null)).status).toBe(401);
    expect((await post(assign)).status).toBe(401);
    expect((await post(status)).status).toBe(401);
    expect(assignTicket).not.toHaveBeenCalled();
  });
  it("the queue is 403 for a requester and 400 for a filter it does not know", async () => {
    expect((await get("", { ...staff, roles: ["REQUESTER"] })).status).toBe(403);
    expect((await get("?status=DONE")).status).toBe(400);
    expect(listQueue).not.toHaveBeenCalled();
    const ok = await get("?priority=HIGH");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
  });
  it("pass the code and the body to the service", async () => {
    expect((await post(assign)).status).toBe(200);
    expect(assignTicket).toHaveBeenCalledWith({ marker: "db" }, staff, "TN-000001", {});
    expect((await post(status, '{"status":"RESOLVED"}')).status).toBe(200);
    expect(changeStatus).toHaveBeenCalledWith({ marker: "db" }, staff, "TN-000001", { status: "RESOLVED" });
  });
});
