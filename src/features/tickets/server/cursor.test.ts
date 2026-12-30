import { describe, expect, it } from "vitest";
import { AppError } from "@/shared/server/errors";
import { decodeCursor, encodeCursor } from "@/features/tickets/server/cursor";

const ID = "550e8400-e29b-41d4-a716-446655440000";
const at = new Date("2026-12-28T10:00:00.123Z");
const bad = (value: string) => {
  try {
    decodeCursor(value);
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected decodeCursor to throw");
};
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

describe("cursor", () => {
  it("round-trips the time (to the millisecond) and the id", () => {
    expect(decodeCursor(encodeCursor({ createdAt: at, id: ID }))).toEqual({ createdAt: at, id: ID });
  });

  it("is URL-safe text", () => {
    expect(encodeCursor({ createdAt: at, id: ID })).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it.each([[""], ["not base64 at all!!"], ["abc"], [b64("text")], [b64(5)], [b64(null)], [b64([])], [b64({})], [b64({ t: "2026-12-28T10:00:00.123Z" })], [b64({ i: ID })],
    [b64({ t: "yesterday", i: ID })], [b64({ t: 12345, i: ID })], [b64({ t: "2026-12-28T10:00:00.123Z", i: "x" })], [b64({ t: "2026-12-28T10:00:00.123Z", i: "'; DROP TABLE" })],
    [b64({ t: "2026-12-28T10:00:00.123Z", i: ID, extra: 1 })], [b64({ t: "2026-13-45T10:00:00.123Z", i: ID })], ["x".repeat(500)]])("refuses %j with 400 and the field name", (value) => {
    const error = bad(value);
    expect([error.code, error.status]).toEqual(["VALIDATION", 400]);
    expect(error.fields).toEqual({ cursor: ["is not valid"] });
  });

  it.each([["2026-02-31T10:00:00.000Z"], ["2026-04-31T10:00:00.000Z"], ["2026-02-29T10:00:00.000Z"], ["2026-12-28T24:00:00.000Z"]])("refuses the impossible date %s (JavaScript would roll it over to another day)", (t) => {
    expect(bad(b64({ t, i: ID })).code).toBe("VALIDATION");
  });

  it("refuses a cursor that is padded to a huge size, even when the content is valid JSON", () => {
    const padded = Buffer.from(`${" ".repeat(5000)}${JSON.stringify({ t: at.toISOString(), i: ID })}`).toString("base64url");
    expect(padded.length).toBeGreaterThan(200);
    expect(bad(padded).code).toBe("VALIDATION");
  });

  it("refuses characters that a decoder would quietly skip, so there is only one text for each position", () => {
    const good = encodeCursor({ createdAt: at, id: ID });
    for (const variant of [`${good}=`, `${good}==`, ` ${good}`, `${good} `, `${good.slice(0, 10)}!${good.slice(10)}`, `${good.slice(0, 10)}+${good.slice(10)}`, `${good.slice(0, 10)}/${good.slice(10)}`, `${good.slice(0, 10)}\n${good.slice(10)}`]) {
      expect(bad(variant).code, JSON.stringify(variant)).toBe("VALIDATION");
    }
  });

  it("never repeats what was sent", () => {
    expect(JSON.stringify(bad("SECRET-VALUE-123").fields)).not.toContain("SECRET-VALUE-123");
  });

  it("refuses a time that is not an exact ISO string (only what encodeCursor writes)", () => {
    expect(bad(b64({ t: "2026-12-28", i: ID })).code).toBe("VALIDATION");
    expect(bad(b64({ t: "2026-12-28T10:00:00Z", i: ID })).code).toBe("VALIDATION");
  });
});
