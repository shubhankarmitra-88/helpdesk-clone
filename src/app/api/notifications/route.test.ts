import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const service = { listNotifications: vi.fn(), markRead: vi.fn() };
vi.mock("@/features/notifications/server/service", () => ({ listNotifications: (...a: unknown[]) => service.listNotifications(...a), markRead: (...a: unknown[]) => service.markRead(...a) }));

const list = await import("@/app/api/notifications/route");
const read = await import("@/app/api/notifications/read/route");
const user = { id: "u-1", email: "r@x.test", name: "R", roles: ["REQUESTER"], groupId: null };
type Handler = (r: Request, c: never) => Promise<Response>;
const call = (handler: unknown, init?: RequestInit) => (handler as Handler)(new Request("http://localhost/x", init), {} as never);
const post = (body: string, type = "application/json") => ({ method: "POST", headers: { "content-type": type }, body });

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(user);
  service.listNotifications.mockReset().mockResolvedValue({ items: [], unread: 0 });
  service.markRead.mockReset().mockResolvedValue(undefined);
});

describe("notification routes", () => {
  it("are 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call(list.GET)).status).toBe(401);
    expect((await call(read.POST, post("{}"))).status).toBe(401);
    expect(service.markRead).not.toHaveBeenCalled();
  });
  it("list and mark for the signed-in person, without caching", async () => {
    const response = await call(list.GET);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ items: [], unread: 0 });
    expect((await call(read.POST, post('{"all":true}'))).status).toBe(200);
    expect(service.markRead).toHaveBeenCalledWith({ marker: "db" }, user, { all: true });
    expect((await call(read.POST, post("x", "text/plain"))).status).toBe(415);
  });
});
