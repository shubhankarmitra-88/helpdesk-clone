import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/shared/server/errors";

// The real current-user module pulls in next-auth, so tests replace it.
const getCurrentUser = vi.fn();
vi.mock("@/shared/auth/current-user", () => ({ getCurrentUser: (...args: unknown[]) => getCurrentUser(...args) }));

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => log }) }));

const { handleAuthed } = await import("@/shared/auth/route");

const user = { id: "u-1", email: "a@digit88.com", name: "A", roles: ["REQUESTER"], groupId: null };
const admin = { ...user, id: "u-2", roles: ["ADMIN", "REQUESTER"] };
const req = (init?: RequestInit) => new Request("http://localhost/api/x", init);

beforeEach(() => {
  vi.clearAllMocks();
  getCurrentUser.mockReset();
});

describe("handleAuthed: signed out", () => {
  it("answers 401 in the shared error shape and never runs the handler", async () => {
    getCurrentUser.mockResolvedValue(null);
    const fn = vi.fn();
    const res = await handleAuthed(fn)(req(), undefined);
    expect(res.status).toBe(401);
    expect(fn).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({
      error: { code: "UNAUTHENTICATED", message: "Sign in required.", requestId: res.headers.get("x-request-id") },
    });
  });

  it("is the same 401 for a deactivated or deleted user (the user loader returns null for them)", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect((await handleAuthed(vi.fn())(req(), undefined)).status).toBe(401);
  });

  it("does not read the request body before the user is known", async () => {
    getCurrentUser.mockResolvedValue(null);
    const request = req({ method: "POST", body: JSON.stringify({ title: "x" }), headers: { "content-type": "application/json" } });
    await handleAuthed(vi.fn())(request, undefined);
    expect(request.bodyUsed).toBe(false);
  });

  it("logs a warning, not an error", async () => {
    getCurrentUser.mockResolvedValue(null);
    await handleAuthed(vi.fn())(req(), undefined);
    expect(log.warn).toHaveBeenCalledWith({ code: "UNAUTHENTICATED" }, "request rejected");
    expect(log.error).not.toHaveBeenCalled();
  });

  it("is 401 even when a permission is required (not 403)", async () => {
    getCurrentUser.mockResolvedValue(null);
    const res = await handleAuthed(vi.fn(), { can: "admin:access" })(req(), undefined);
    expect(res.status).toBe(401);
  });
});

describe("handleAuthed: signed in", () => {
  it("runs the handler once with the user, request, context and request id", async () => {
    getCurrentUser.mockResolvedValue(user);
    const fn = vi.fn(async () => Response.json({ ok: true }, { status: 201 }));
    const request = req();
    const ctx = { params: { code: "TN-000001" } };
    const res = await handleAuthed<typeof ctx>(fn)(request, ctx);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(fn).toHaveBeenCalledTimes(1);
    const arg = (fn.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(arg.user).toBe(user);
    expect(arg.request).toBe(request);
    expect(arg.context).toBe(ctx);
    expect(arg.requestId).toBe(res.headers.get("x-request-id"));
  });

  it("looks the user up exactly once per request", async () => {
    getCurrentUser.mockResolvedValue(user);
    await handleAuthed(async () => Response.json({}))(req(), undefined);
    expect(getCurrentUser).toHaveBeenCalledTimes(1);
  });

  it("keeps the shared behavior of handle(): request id header and error mapping", async () => {
    getCurrentUser.mockResolvedValue(user);
    const notFound = await handleAuthed(async () => {
      throw new AppError("NOT_FOUND", "Ticket not found");
    })(req(), undefined);
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("x-request-id")).toBeTruthy();

    const boom = await handleAuthed(async () => {
      throw new Error("db password=hunter2");
    })(req(), undefined);
    expect(boom.status).toBe(500);
    expect(JSON.stringify(await boom.json())).not.toContain("hunter2");
  });

  it("answers 500 (not 401, and no handler call) when the user lookup itself fails", async () => {
    getCurrentUser.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const fn = vi.fn();
    const res = await handleAuthed(fn)(req(), undefined);
    expect(res.status).toBe(500);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("handleAuthed: required permission", () => {
  it("answers 403 and does not run the handler when the user lacks it", async () => {
    getCurrentUser.mockResolvedValue(user);
    const fn = vi.fn();
    const res = await handleAuthed(fn, { can: "admin:access" })(req(), undefined);
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatchObject({ code: "FORBIDDEN", message: "You are not allowed to do that." });
    expect(fn).not.toHaveBeenCalled();
  });

  it("runs the handler when the user has it", async () => {
    getCurrentUser.mockResolvedValue(admin);
    const fn = vi.fn(async () => Response.json({ ok: true }));
    const res = await handleAuthed(fn, { can: "admin:access" })(req(), undefined);
    expect(res.status).toBe(200);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("checks the permission for the right action (queue:view is not admin:access)", async () => {
    getCurrentUser.mockResolvedValue(admin);
    expect((await handleAuthed(vi.fn(), { can: "queue:view" })(req(), undefined)).status).toBe(403);
  });
});
