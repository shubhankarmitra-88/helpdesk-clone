import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const editTicket = vi.fn();
const withdrawTicket = vi.fn();
vi.mock("@/features/tickets/server/edit", () => ({ editTicket: (...a: unknown[]) => editTicket(...a), withdrawTicket: (...a: unknown[]) => withdrawTicket(...a) }));

const { PATCH } = await import("@/app/api/tickets/[code]/route");
const withdraw = await import("@/app/api/tickets/[code]/withdraw/route");
const user = { id: "u-1", email: "r@x.test", name: "R", roles: ["REQUESTER"], groupId: null };
const call = (handler: typeof PATCH, method: string, body?: string, type = "application/json") =>
  handler(new Request("http://localhost/api/tickets/TN-000001", { method, headers: body === undefined ? {} : { "content-type": type }, body }), { params: Promise.resolve({ code: "TN-000001" }) } as never);

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(user);
  editTicket.mockReset().mockResolvedValue({ code: "TN-000001" });
  withdrawTicket.mockReset().mockResolvedValue({ code: "TN-000001" });
});

describe("PATCH /api/tickets/:code and POST /api/tickets/:code/withdraw", () => {
  it("are 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call(PATCH, "PATCH", "{}")).status).toBe(401);
    expect((await call(withdraw.POST as unknown as typeof PATCH, "POST")).status).toBe(401);
    expect(editTicket).not.toHaveBeenCalled();
    expect(withdrawTicket).not.toHaveBeenCalled();
  });
  it("pass the user, the code and the body to the service, without caching", async () => {
    const edited = await call(PATCH, "PATCH", '{"title":"t"}');
    expect(edited.status).toBe(200);
    expect(edited.headers.get("cache-control")).toBe("no-store");
    expect(editTicket).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", { title: "t" });
    expect((await call(withdraw.POST as unknown as typeof PATCH, "POST")).status).toBe(200);
    expect(withdrawTicket).toHaveBeenCalledWith({ marker: "db" }, user, "TN-000001", {});
  });
  it("accept JSON only", async () => {
    expect((await call(PATCH, "PATCH", "title=x", "application/x-www-form-urlencoded")).status).toBe(415);
    expect((await call(withdraw.POST as unknown as typeof PATCH, "POST", "x", "text/plain")).status).toBe(415);
    expect(editTicket).not.toHaveBeenCalled();
  });
});
