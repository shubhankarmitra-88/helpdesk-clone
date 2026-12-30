import { describe, expect, it } from "vitest";
import { AppError, type FieldErrors } from "@/shared/server/errors";
import { parseDecisionBody } from "@/features/approvals/server/input";

const problems = (kind: "approve" | "reject" | "request_changes", body: Record<string, unknown>): FieldErrors => {
  try {
    parseDecisionBody(kind, body);
  } catch (e) {
    expect((e as AppError).code).toBe("VALIDATION");
    return (e as AppError).fields!;
  }
  throw new Error("expected the body to be refused");
};

describe("approve", () => {
  it("needs no input", () => {
    expect(parseDecisionBody("approve", {})).toEqual({});
  });

  it("accepts the version the page showed", () => {
    expect(parseDecisionBody("approve", { expectedVersion: 3 })).toEqual({ expectedVersion: 3 });
  });

  it("takes no reason (approving is not explained)", () => {
    expect(problems("approve", { reason: "fine" })).toEqual({ reason: ["is not a field of this request"] });
  });
});

describe.each(["reject", "request_changes"] as const)("%s", (kind) => {
  it("passes the reason on as it is (the state machine trims it and checks it)", () => {
    expect(parseDecisionBody(kind, { reason: "  Budget is frozen " })).toEqual({ reason: "  Budget is frozen " });
  });

  it("passes a missing or wrong reason on too, so the state machine reports it in one place", () => {
    expect(parseDecisionBody(kind, {})).toEqual({});
    expect(parseDecisionBody(kind, { reason: 5 })).toEqual({ reason: 5 });
  });

  it("accepts both the reason and the version", () => {
    expect(parseDecisionBody(kind, { reason: "x", expectedVersion: 2 })).toEqual({ reason: "x", expectedVersion: 2 });
  });
});

describe("expectedVersion", () => {
  it.each([[1], [2], [2147483647]])("accepts %s", (v) => {
    expect(parseDecisionBody("approve", { expectedVersion: v })).toEqual({ expectedVersion: v });
  });

  it.each([[0], [-1], [1.5], ["1"], [null], [true], [2147483648], [Number.MAX_SAFE_INTEGER], [NaN], [Infinity], [[1]], [{}]])("refuses %j", (v) => {
    expect(problems("approve", { expectedVersion: v })).toEqual({ expectedVersion: ["must be a whole number from 1 to 2147483647"] });
  });
});

describe("unknown fields", () => {
  it("are refused and named", () => {
    expect(problems("approve", { status: "DONE", approverId: "x" })).toEqual({ status: ["is not a field of this request"], approverId: ["is not a field of this request"] });
  });

  it("do not crash on names that are JavaScript internals", () => {
    const body = JSON.parse('{"__proto__": {"a": 1}, "constructor": 1}');
    expect(Object.keys(problems("approve", body)).sort()).toEqual(["__proto__", "constructor"]);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  it("are capped", () => {
    const many = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, 1]));
    const fields = problems("approve", many);
    expect(Object.keys(fields).length).toBeLessThanOrEqual(21);
    expect(JSON.stringify(fields)).toContain("280 more unknown fields");
  });

  it("are cut to 40 characters when they are named, so a huge name is never echoed back", () => {
    const fields = problems("approve", { ["n".repeat(100)]: 1 });
    expect(Object.keys(fields)).toEqual([`${"n".repeat(40)}…`]);
  });

  it("are reported together with a bad version", () => {
    expect(Object.keys(problems("reject", { expectedVersion: 0, x: 1 })).sort()).toEqual(["expectedVersion", "x"]);
  });

  it("never repeat what was sent", () => {
    expect(JSON.stringify(problems("approve", { expectedVersion: "SECRET-VALUE-123", "SECRET-NAME-123": 1 }))).not.toContain("SECRET-VALUE-123");
  });
});
