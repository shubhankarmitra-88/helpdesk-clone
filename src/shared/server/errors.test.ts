import { describe, expect, it } from "vitest";
import { AppError, FieldErrorCollector, INTERNAL_MESSAGE, statusFor, toErrorBody } from "@/shared/server/errors";

describe("AppError", () => {
  it("maps each code to the status in docs/engineering/TECH_DESIGN.md §5", () => {
    expect(statusFor("VALIDATION")).toBe(400);
    expect(statusFor("UNAUTHENTICATED")).toBe(401);
    expect(statusFor("FORBIDDEN")).toBe(403);
    expect(statusFor("NOT_FOUND")).toBe(404);
    expect(statusFor("INVALID_STATE")).toBe(409);
    expect(statusFor("VERSION_CONFLICT")).toBe(409);
    expect(statusFor("PAYLOAD_TOO_LARGE")).toBe(413);
    expect(statusFor("UNSUPPORTED_TYPE")).toBe(415);
    expect(statusFor("NO_APPROVER")).toBe(409);
    expect(statusFor("IDEMPOTENCY_CONFLICT")).toBe(409);
    expect(statusFor("RATE_LIMITED")).toBe(429);
    expect(statusFor("NUDGE_NOT_AVAILABLE")).toBe(429);
    expect(statusFor("INTERNAL")).toBe(500);
    expect(statusFor("UNAVAILABLE")).toBe(503);
  });

  it("carries code, status, fields and cause", () => {
    const cause = new Error("db exploded");
    const error = new AppError("VALIDATION", "bad", { fields: { title: ["Required"] }, cause });
    expect(error).toBeInstanceOf(Error);
    expect(error.code).toBe("VALIDATION");
    expect(error.status).toBe(400);
    expect(error.fields).toEqual({ title: ["Required"] });
    expect(error.cause).toBe(cause);
  });
});

describe("toErrorBody", () => {
  it("returns the shared shape with the request id", () => {
    const body = toErrorBody(new AppError("NOT_FOUND", "Ticket not found"), "req-12345678");
    expect(body).toEqual({ error: { code: "NOT_FOUND", message: "Ticket not found", requestId: "req-12345678" } });
  });

  it("includes field errors only when present", () => {
    const body = toErrorBody(new AppError("VALIDATION", "bad", { fields: { a: ["x"] } }), "r");
    expect(body.error.fields).toEqual({ a: ["x"] });
    expect(toErrorBody(new AppError("NOT_FOUND", "n"), "r").error).not.toHaveProperty("fields");
  });

  it("hides the message of an INTERNAL error", () => {
    const body = toErrorBody(new AppError("INTERNAL", "connect ECONNREFUSED 10.0.0.5:5432 password=hunter2"), "r");
    expect(body.error.message).toBe(INTERNAL_MESSAGE);
    expect(JSON.stringify(body)).not.toContain("hunter2");
  });
});

describe("FieldErrorCollector", () => {
  it("collects messages per field, in the order they were added", () => {
    const c = new FieldErrorCollector();
    c.add("title", "is required");
    c.add("priority", "bad");
    c.add("title", "second");
    expect(c.toObject()).toEqual({ title: ["is required", "second"], priority: ["bad"] });
    expect(c.size).toBe(2);
  });

  it("is empty at the start", () => {
    const c = new FieldErrorCollector();
    expect([c.size, c.toObject()]).toEqual([0, {}]);
  });

  it("treats names that are JavaScript internals as plain names", () => {
    const c = new FieldErrorCollector();
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) c.add(name, "x");
    const out = c.toObject();
    expect(Object.keys(out).sort()).toEqual(["__proto__", "constructor", "hasOwnProperty", "toString"]);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype); // not replaced
    expect(JSON.parse(JSON.stringify(out))).toEqual(JSON.parse('{"__proto__":["x"],"constructor":["x"],"toString":["x"],"hasOwnProperty":["x"]}'));
  });

  it("throws a VALIDATION error with the collected fields, and only when there are some", () => {
    const c = new FieldErrorCollector();
    expect(() => c.throwIfAny()).not.toThrow();
    c.add("a", "bad");
    try {
      c.throwIfAny();
    } catch (e) {
      expect([(e as AppError).code, (e as AppError).message, (e as AppError).fields]).toEqual(["VALIDATION", "Some fields are not valid.", { a: ["bad"] }]);
      return;
    }
    throw new Error("expected throwIfAny to throw");
  });
});
