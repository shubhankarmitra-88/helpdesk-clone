import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError, type ErrorCode, type FieldErrors } from "@/shared/server/errors";

const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...a: unknown[]) => getCurrentUser(...a) }));
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }) }) }));
vi.mock("@/shared/server/db", () => ({ getDb: () => ({ marker: "db" }) }));
const decide = vi.fn();
vi.mock("@/features/approvals/server/service", () => ({ decide: (...a: unknown[]) => decide(...a) }));

const routes = {
  approve: await import("@/app/api/tickets/[code]/approve/route"),
  reject: await import("@/app/api/tickets/[code]/reject/route"),
  request_changes: await import("@/app/api/tickets/[code]/request-changes/route"),
} as const;
const urlName = { approve: "approve", reject: "reject", request_changes: "request-changes" } as const;
type Kind = keyof typeof routes;

const approver = { id: "u-2", email: "m@x.test", name: "M", roles: ["APPROVER", "REQUESTER"], groupId: null };
const call = (kind: Kind, init: { body?: string | null; headers?: Record<string, string>; code?: string } = {}) => {
  const code = init.code ?? "TN-000001";
  const headers = init.body === null || init.body === undefined ? (init.headers ?? {}) : { "content-type": "application/json", ...init.headers };
  const request = new Request(`http://localhost/api/tickets/${code}/${urlName[kind]}`, { method: "POST", headers, body: init.body ?? undefined });
  return { request, response: routes[kind].POST(request, { params: Promise.resolve({ code }) } as never) };
};

beforeEach(() => {
  getCurrentUser.mockReset().mockResolvedValue(approver);
  decide.mockReset().mockResolvedValue({ code: "TN-000001", status: "PENDING_ASSIGNMENT" });
});

describe.each(Object.keys(routes) as Kind[])("POST /api/tickets/:code/%s", (kind) => {
  it("is 401 when signed out, and reads nothing", async () => {
    getCurrentUser.mockResolvedValue(null);
    const { request, response } = call(kind, { body: "{}" });
    expect((await response).status).toBe(401);
    expect(request.bodyUsed).toBe(false);
    expect(decide).not.toHaveBeenCalled();
  });

  it("is the only method of the route", () => {
    expect(Object.keys(routes[kind]).sort()).toEqual(["POST"]);
  });

  it("passes the user, the code, the kind and the body to the service, and returns the ticket without caching", async () => {
    const res = await call(kind, { body: JSON.stringify({ reason: "No budget", expectedVersion: 2 }), code: "TN-000042" }).response;
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ticket: { code: "TN-000001", status: "PENDING_ASSIGNMENT" } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-request-id")).toBeTruthy();
    expect(decide).toHaveBeenCalledWith({ marker: "db" }, approver, "TN-000042", kind, { reason: "No budget", expectedVersion: 2 });
  });

  it("works without a body: the service gets {} (and reports a missing reason itself)", async () => {
    expect((await call(kind).response).status).toBe(200);
    expect((await call(kind, { body: "" }).response).status).toBe(200);
    expect((await call(kind, { body: "  \n" }).response).status).toBe(200);
    expect(decide.mock.calls.map((c) => c[4])).toEqual([{}, {}, {}]);
  });

  it("is 415 for a body that is not JSON, 413 for a body that is too large, 400 for broken JSON or an array; the service is not called", async () => {
    expect((await call(kind, { body: "hello", headers: { "content-type": "text/plain" } }).response).status).toBe(415);
    expect((await call(kind, { body: JSON.stringify({ reason: "x".repeat(70_000) }) }).response).status).toBe(413);
    expect((await call(kind, { body: "{oops" }).response).status).toBe(400);
    expect((await call(kind, { body: "[1]" }).response).status).toBe(400);
    expect(decide).not.toHaveBeenCalled();
  });

  const cases: [ErrorCode, number, { fields?: FieldErrors }][] = [
    ["NOT_FOUND", 404, {}],
    ["FORBIDDEN", 403, {}],
    ["INVALID_STATE", 409, {}],
    ["VERSION_CONFLICT", 409, {}],
    ["VALIDATION", 400, { fields: { reason: ["is required"] } }],
  ];
  it.each(cases)("passes a %s from the service on as %s in the shared error shape", async (code, status, extra) => {
    decide.mockRejectedValue(new AppError(code, "message from the service", extra));
    const res = await call(kind, { body: "{}" }).response;
    expect(res.status).toBe(status);
    const { error } = await res.json();
    expect(error).toMatchObject({ code, requestId: res.headers.get("x-request-id") });
    if ("fields" in extra) expect(error.fields).toEqual(extra.fields);
  });

  it("answers 500 without details when something unexpected happens", async () => {
    decide.mockRejectedValue(new Error("connect ECONNREFUSED password=hunter2"));
    const res = await call(kind, { body: "{}" }).response;
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});
