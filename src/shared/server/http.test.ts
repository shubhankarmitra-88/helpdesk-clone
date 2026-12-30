import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "@/shared/server/errors";

const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock("@/shared/server/log", () => ({ getLogger: () => ({ child: () => log }) }));

const { handle, json, resolveRequestId } = await import("@/shared/server/http");

const req = (path = "/api/x", headers: Record<string, string> = {}) =>
  new Request(`http://localhost${path}`, { headers });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolveRequestId", () => {
  it("reuses a safe incoming id", () => {
    expect(resolveRequestId("abc-12345_XYZ")).toBe("abc-12345_XYZ");
  });

  it.each([[null], [""], ["short"], ["has space in it 123"], ['bad"\n{"level":"fatal"}'], ["x".repeat(65)]])(
    "replaces an unsafe or missing id: %s",
    (value) => {
      const id = resolveRequestId(value);
      expect(id).not.toBe(value);
      expect(id).toMatch(/^[0-9a-f-]{36}$/);
    },
  );
});

describe("handle", () => {
  it("passes the response through and adds x-request-id", async () => {
    const res = await handle(async () => json({ ok: true }))(req(), undefined);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reuses a safe incoming x-request-id", async () => {
    const res = await handle(async (_r, _c, id) => json({ id }))(req("/api/x", { "x-request-id": "trace-abcdef12" }), undefined);
    expect(res.headers.get("x-request-id")).toBe("trace-abcdef12");
    expect(await res.json()).toEqual({ id: "trace-abcdef12" });
  });

  it("maps an AppError to its status and the shared body", async () => {
    const res = await handle(async () => {
      throw new AppError("NOT_FOUND", "Ticket not found");
    })(req(), undefined);
    expect(res.status).toBe(404);
    const body = await res.json();
    expect(body).toEqual({ error: { code: "NOT_FOUND", message: "Ticket not found", requestId: res.headers.get("x-request-id") } });
  });

  it("maps a ZodError to 400 with per-field messages", async () => {
    const schema = z.object({ title: z.string().min(1), "n": z.number() });
    const res = await handle(async () => {
      schema.parse({ title: "", n: "x" });
      return json({});
    })(req(), undefined);
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error.code).toBe("VALIDATION");
    expect(Object.keys(error.fields).sort()).toEqual(["n", "title"]);
  });

  it("maps a ZodError whose path contains a client-chosen name like __proto__ to 400, not a crash", async () => {
    const schema = z.record(z.string(), z.number());
    const input = JSON.parse('{"__proto__": "x", "constructor": "y", "ok": 1}');
    const res = await handle(async () => {
      schema.parse(input);
      return json({});
    })(req(), undefined);
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(Object.keys(error.fields)).toContain("constructor"); // zod itself skips "__proto__"; "constructor" is the name that used to crash
  });

  it("turns an unknown error into a generic 500 without leaking the message or stack", async () => {
    const res = await handle(async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432 password=hunter2");
    })(req(), undefined);
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).toContain("INTERNAL");
    expect(text).toContain("requestId");
    expect(text).not.toContain("ECONNREFUSED");
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("at ");
  });

  it("logs a 5xx at error level with the original error, and a 4xx at warn", async () => {
    const boom = new Error("boom");
    await handle(async () => {
      throw boom;
    })(req(), undefined);
    expect(log.error).toHaveBeenCalledWith(expect.objectContaining({ err: boom, code: "INTERNAL" }), "request failed");

    await handle(async () => {
      throw new AppError("FORBIDDEN", "no");
    })(req(), undefined);
    expect(log.warn).toHaveBeenCalledWith({ code: "FORBIDDEN" }, "request rejected");
    expect(log.error).toHaveBeenCalledTimes(1);
  });

  it("writes one request line with method, path, status and duration, and no query string", async () => {
    await handle(async () => json({}, { status: 201 }))(
      new Request("http://localhost/api/tickets?token=SECRET&q=laptop", { method: "POST" }),
      undefined,
    );
    expect(log.info).toHaveBeenCalledTimes(1);
    const [fields, message] = log.info.mock.calls[0];
    expect(message).toBe("request");
    expect(fields).toMatchObject({ method: "POST", path: "/api/tickets", status: 201 });
    expect(typeof fields.durationMs).toBe("number");
    expect(JSON.stringify(fields)).not.toContain("SECRET");
  });

  it("passes the route context to the handler", async () => {
    const res = await handle<{ params: { code: string } }>(async (_r, ctx) => json(ctx.params))(req(), { params: { code: "TN-000001" } });
    expect(await res.json()).toEqual({ code: "TN-000001" });
  });
});
