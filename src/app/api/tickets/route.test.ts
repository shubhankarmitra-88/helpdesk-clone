import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, type ErrorCode, type FieldErrors } from "@/shared/server/errors";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const createTicket = vi.fn();
const listTickets = vi.fn();
vi.mock("@/features/tickets/server/service", () => ({ createTicket: (...a: unknown[]) => createTicket(...a), listTickets: (...a: unknown[]) => listTickets(...a) }));

const { POST, GET } = await import("@/app/api/tickets/route");
const requester = { id: "u-1", email: "a@x.test", name: "A", roles: ["REQUESTER"], groupId: null };
const goodBody = { categoryKey: "hardware", title: "t", description: "d" };
const post = (body: unknown = goodBody, headers: Record<string, string> = { "content-type": "application/json" }, raw?: string) =>
  POST(new Request("http://localhost/api/tickets", { method: "POST", headers, body: raw ?? JSON.stringify(body) }), undefined);
const get = (qs = "") => GET(new Request(`http://localhost/api/tickets${qs}`), undefined);

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(requester);
  createTicket.mockReset();
  listTickets.mockReset();
});

describe("POST /api/tickets", () => {
  it("is 401 when signed out, and reads nothing", async () => {
    getCurrentUser.mockResolvedValue(null);
    const request = new Request("http://localhost/api/tickets", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const res = await POST(request, undefined);
    expect(res.status).toBe(401);
    expect(request.bodyUsed).toBe(false);
    expect(createTicket).not.toHaveBeenCalled();
  });

  it("is 403 for a user who may not raise requests", async () => {
    getCurrentUser.mockResolvedValue({ ...requester, roles: ["RESOLVER"] });
    expect((await post()).status).toBe(403);
    expect(createTicket).not.toHaveBeenCalled();
  });

  it("is 415 for a body that is not JSON, 413 for a body that is too large, 400 for broken JSON, and the service is never called", async () => {
    expect((await post(null, { "content-type": "text/plain" }, "hello")).status).toBe(415);
    expect((await post({ t: "x".repeat(70_000) })).status).toBe(413);
    const broken = await post(null, { "content-type": "application/json" }, "{oops");
    expect([broken.status, (await broken.json()).error.message]).toEqual([400, "The request body is not valid JSON."]);
    expect((await post(null, { "content-type": "application/json" }, "[1]")).status).toBe(400);
    expect(createTicket).not.toHaveBeenCalled();
  });

  it("creates: 201 with the ticket, its address and no caching", async () => {
    createTicket.mockResolvedValue({ ticket: { code: "TN-000007", title: "t" }, created: true });
    const res = await post();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ticket: { code: "TN-000007", title: "t" } });
    expect(res.headers.get("location")).toBe("/api/tickets/TN-000007");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("idempotent-replay")).toBeNull();
  });

  it("passes the user, the parsed body and the Idempotency-Key header to the service", async () => {
    createTicket.mockResolvedValue({ ticket: { code: "TN-000001" }, created: true });
    await post(goodBody, { "content-type": "application/json", "idempotency-key": "form-42" });
    expect(createTicket).toHaveBeenCalledWith({ marker: "db" }, requester, goodBody, { idempotencyKey: "form-42" });
  });

  it("passes no key when the header is missing", async () => {
    createTicket.mockResolvedValue({ ticket: { code: "TN-000001" }, created: true });
    await post();
    expect(createTicket.mock.calls[0][3]).toEqual({ idempotencyKey: null });
  });

  it("answers a repeated request with 200 and says it is a replay", async () => {
    createTicket.mockResolvedValue({ ticket: { code: "TN-000007" }, created: false });
    const res = await post();
    expect(res.status).toBe(200);
    expect(res.headers.get("idempotent-replay")).toBe("true");
    expect(res.headers.get("location")).toBe("/api/tickets/TN-000007");
  });

  const cases: [ErrorCode, number, { fields?: FieldErrors }][] = [
    ["VALIDATION", 400, { fields: { title: ["is required"] } }],
    ["NO_APPROVER", 409, {}],
    ["IDEMPOTENCY_CONFLICT", 409, {}],
    ["UNAVAILABLE", 503, {}],
  ];
  it.each(cases)("passes a %s from the service on as %s in the shared error shape", async (code, status, extra) => {
    createTicket.mockRejectedValue(new AppError(code, "message from the service", extra));
    const res = await post();
    expect(res.status).toBe(status);
    const { error } = await res.json();
    expect(error).toMatchObject({ code, message: expect.any(String), requestId: res.headers.get("x-request-id") });
    if ("fields" in extra) expect(error.fields).toEqual(extra.fields);
  });

  it("answers 500 without details when something unexpected happens", async () => {
    createTicket.mockRejectedValue(new Error("connect ECONNREFUSED password=hunter2"));
    const res = await post();
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});

describe("GET /api/tickets", () => {
  it("is 401 when signed out and 403 without the requester role", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ ...requester, roles: ["RESOLVER"] });
    expect((await get()).status).toBe(403);
    expect(listTickets).not.toHaveBeenCalled();
  });

  it("reads the query string, calls the service, and returns { tickets, nextCursor } without caching", async () => {
    listTickets.mockResolvedValue({ tickets: [{ code: "TN-000001" }], nextCursor: "abc", total: 41 });
    const res = await get("?status=DONE&category=hardware&q=%20wifi%20&limit=5");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ tickets: [{ code: "TN-000001" }], nextCursor: "abc", total: 41 });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(listTickets).toHaveBeenCalledWith({ marker: "db" }, requester, { status: "DONE", categoryKey: "hardware", search: "wifi", limit: 5 });
  });

  it("uses the defaults with no query string", async () => {
    listTickets.mockResolvedValue({ tickets: [], nextCursor: null });
    await get();
    expect(listTickets.mock.calls[0][2]).toEqual({ limit: 20 });
  });

  it("refuses a bad query with 400 and the field names, and never calls the service", async () => {
    const res = await get("?status=nope&limit=999&typo=1&q=");
    expect(res.status).toBe(400);
    expect(Object.keys((await res.json()).error.fields).sort()).toEqual(["limit", "q", "status", "typo"]);
    expect(listTickets).not.toHaveBeenCalled();
  });

  it("does not crash on query names that are JavaScript internals", async () => {
    const res = await get("?__proto__=1&constructor=2");
    expect(res.status).toBe(400);
  });
});
