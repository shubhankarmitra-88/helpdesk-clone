import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/server/errors";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const getTicket = vi.fn();
vi.mock("@/features/tickets/server/service", () => ({ getTicket: (...a: unknown[]) => getTicket(...a) }));

const { GET } = await import("@/app/api/tickets/[code]/route");
const requester = { id: "u-1", email: "a@x.test", name: "A", roles: ["REQUESTER"], groupId: null };
const call = (code: string) => GET(new Request(`http://localhost/api/tickets/${code}`), { params: Promise.resolve({ code }) } as never);

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(requester);
  getTicket.mockReset();
});

describe("GET /api/tickets/:code", () => {
  it("is 401 when signed out", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await call("TN-000001")).status).toBe(401);
    expect(getTicket).not.toHaveBeenCalled();
  });

  it("returns the ticket the service gives, without caching, and passes the code", async () => {
    getTicket.mockResolvedValue({ code: "TN-000001", title: "t" });
    const res = await call("TN-000001");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ticket: { code: "TN-000001", title: "t" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(getTicket).toHaveBeenCalledWith({ marker: "db" }, requester, "TN-000001");
  });

  it("is 404 in the shared error shape when the service says so", async () => {
    getTicket.mockRejectedValue(new AppError("NOT_FOUND", "Ticket not found"));
    const res = await call("TN-000009");
    expect(res.status).toBe(404);
    expect((await res.json()).error).toMatchObject({ code: "NOT_FOUND", message: "Ticket not found" });
  });

  it("does not need the REQUESTER role: anyone who may see the ticket (an approver, a resolver) may read it", async () => {
    getCurrentUser.mockResolvedValue({ ...requester, roles: ["RESOLVER"] });
    getTicket.mockResolvedValue({ code: "TN-000001" });
    expect((await call("TN-000001")).status).toBe(200); // the service decides with the permission policy
  });

  it("answers 500 without details when something unexpected happens", async () => {
    getTicket.mockRejectedValue(new Error("secret internal detail"));
    const res = await call("TN-000001");
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret internal detail");
  });
});
