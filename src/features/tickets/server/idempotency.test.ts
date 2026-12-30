import { describe, expect, it } from "vitest";
import { AppError } from "@/shared/server/errors";
import { parseIdempotencyKey } from "@/features/tickets/server/idempotency";

const bad = (value: string | null | undefined) => {
  try {
    parseIdempotencyKey(value);
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected a refusal");
};

describe("parseIdempotencyKey", () => {
  it("is optional: no header means no key", () => {
    expect(parseIdempotencyKey(null)).toBeNull();
    expect(parseIdempotencyKey(undefined)).toBeNull();
  });

  it.each([["a"], ["abc-123"], ["A_b.c:d-e"], ["x".repeat(128)], ["550e8400-e29b-41d4-a716-446655440000"]])("accepts %j and returns it unchanged", (key) => {
    expect(parseIdempotencyKey(key)).toBe(key);
  });

  it.each([[""], [" "], [" abc"], ["abc "], ["a b"], ["x".repeat(129)], ["new\nline"], ["semi;colon"], ["quote\""], ["emoji😀"], ["slash/x"], ["null\u0000"]])("refuses %j with 400 and the header name", (key) => {
    const error = bad(key);
    expect([error.code, error.status]).toEqual(["VALIDATION", 400]);
    expect(error.fields).toEqual({ "Idempotency-Key": ["must be 1 to 128 characters: letters, digits, _ . : -"] });
  });

  it("never repeats what was sent", () => {
    expect(JSON.stringify(bad("SECRET VALUE 123").fields)).not.toContain("SECRET");
  });
});
