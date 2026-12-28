import { describe, expect, it } from "vitest";
import { AppError, INTERNAL_MESSAGE, statusFor, toErrorBody } from "@/server/errors";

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
