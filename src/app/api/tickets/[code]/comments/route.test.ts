import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const service = { listComments: vi.fn(), addComment: vi.fn(), editComment: vi.fn(), deleteComment: vi.fn() };
vi.mock("@/features/comments/server/service", () => ({
  listComments: (...a: unknown[]) => service.listComments(...a),
  addComment: (...a: unknown[]) => service.addComment(...a),
  editComment: (...a: unknown[]) => service.editComment(...a),
  deleteComment: (...a: unknown[]) => service.deleteComment(...a),
}));

const list = await import("@/app/api/tickets/[code]/comments/route");
const one = await import("@/app/api/tickets/[code]/comments/[id]/route");
const user = { id: "u-1", email: "r@x.test", name: "R", roles: ["REQUESTER"], groupId: null };
type Handler = (r: Request, c: never) => Promise<Response>;
const call = (handler: unknown, method: string, body?: string, type = "application/json") =>
  (handler as Handler)(new Request("http://localhost/x", { method, headers: body === undefined ? {} : { "content-type": type }, body }), { params: Promise.resolve({ code: "TN-000001", id: "c1" }) } as never);

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(user);
  for (const fn of Object.values(service)) fn.mockReset().mockResolvedValue([]);
});

describe("comment routes", () => {
  it("are 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    for (const [handler, method] of [[list.GET, "GET"], [list.POST, "POST"], [one.PATCH, "PATCH"], [one.DELETE, "DELETE"]] as const) {
      expect((await call(handler, method)).status).toBe(401);
    }
    for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
  });
  it("pass the code, the id and the body to the service, without caching", async () => {
    expect((await call(list.GET, "GET")).headers.get("cache-control")).toBe("no-store");
    expect((await call(list.POST, "POST", '{"body":"x"}')).status).toBe(201);
    expect(service.addComment).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", { body: "x" });
    expect((await call(one.PATCH, "PATCH", '{"body":"y"}')).status).toBe(200);
    expect(service.editComment).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", "c1", { body: "y" });
    expect((await call(one.DELETE, "DELETE")).status).toBe(200);
    expect(service.deleteComment).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", "c1");
  });
  it("accept JSON only", async () => {
    expect((await call(list.POST, "POST", "x", "text/plain")).status).toBe(415);
    expect((await call(one.PATCH, "PATCH", "x", "text/plain")).status).toBe(415);
  });
});
