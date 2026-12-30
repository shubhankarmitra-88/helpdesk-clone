import { describe, expect, it } from "vitest";
import { AppError, type FieldErrors } from "@/shared/server/errors";
import { encodeCursor } from "@/features/tickets/server/cursor";
import { parseInboxQuery, parseListQuery } from "@/features/tickets/server/query";

const q = (s: string) => parseListQuery(new URLSearchParams(s));
const problems = (s: string): FieldErrors => {
  try {
    q(s);
  } catch (e) {
    expect((e as AppError).code).toBe("VALIDATION");
    return (e as AppError).fields!;
  }
  throw new Error("expected the query to be refused");
};

describe("parseListQuery", () => {
  it("has defaults: 20 per page, no filters", () => {
    expect(q("")).toEqual({ limit: 20 });
  });

  it("reads every filter", () => {
    const cursor = encodeCursor({ createdAt: new Date("2026-12-28T10:00:00.123Z"), id: "550e8400-e29b-41d4-a716-446655440000" });
    expect(q(`status=PENDING_ASSIGNMENT&category=hardware&priority=HIGH&limit=50&cursor=${cursor}`)).toEqual({
      status: "PENDING_ASSIGNMENT", categoryKey: "hardware", priority: "HIGH", limit: 50,
      cursor: { createdAt: new Date("2026-12-28T10:00:00.123Z"), id: "550e8400-e29b-41d4-a716-446655440000" },
    });
  });

  it("accepts every status and priority value", () => {
    for (const status of ["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON", "RESOLVED", "DONE", "WITHDRAWN", "REJECTED"]) expect(q(`status=${status}`).status).toBe(status);
    for (const priority of ["LOW", "MEDIUM", "HIGH", "CRITICAL"]) expect(q(`priority=${priority}`).priority).toBe(priority);
  });

  it.each([["status=done"], ["status=ARCHIVED"], ["status="], ["status=%20DONE"]])("refuses %s", (s) => {
    expect(problems(s)).toHaveProperty("status");
  });

  it.each([["priority=high"], ["priority=URGENT"], ["priority="]])("refuses %s", (s) => {
    expect(problems(s)).toHaveProperty("priority");
  });

  it.each([["category=Hardware"], ["category=a b"], ["category=../x"], ["category="], [`category=${"a".repeat(41)}`]])("refuses %s", (s) => {
    expect(problems(s)).toHaveProperty("category");
  });

  it.each([["limit=1", 1], ["limit=20", 20], ["limit=50", 50]])("accepts %s", (s, n) => {
    expect(q(s).limit).toBe(n);
  });

  it.each([["limit=0"], ["limit=51"], ["limit=-1"], ["limit=1.5"], ["limit=abc"], ["limit="], ["limit=1e1"], ["limit=%2B5"], ["limit=0x10"]])("refuses %s", (s) => {
    expect(problems(s)).toHaveProperty("limit");
  });

  it("refuses a bad cursor with the field name cursor", () => {
    expect(problems("cursor=garbage")).toEqual({ cursor: ["is not valid"] });
  });

  it("refuses a parameter it does not know (a typo would otherwise show everything)", () => {
    expect(problems("statuss=DONE")).toEqual({ statuss: ["is not a filter"] });
  });

  it("handles parameter names that are also JavaScript internals, without crashing", () => {
    const fields = problems("__proto__=1&constructor=2&toString=3&hasOwnProperty=4");
    expect(Object.keys(fields).sort()).toEqual(["__proto__", "constructor", "hasOwnProperty", "toString"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("refuses the same parameter twice", () => {
    expect(problems("status=DONE&status=ASSIGNED")).toEqual({ status: ["can be given only once"] });
  });

  it("reports every problem at once", () => {
    expect(Object.keys(problems("status=x&priority=y&limit=0&zzz=1")).sort()).toEqual(["limit", "priority", "status", "zzz"]);
  });

  it("caps the unknown parameters it names", () => {
    const many = Array.from({ length: 300 }, (_, i) => `k${i}=1`).join("&");
    const fields = problems(many);
    expect(Object.keys(fields).length).toBeLessThanOrEqual(21);
  });
});

describe("parseListQuery: search (?q=)", () => {
  it("reads a word, trimmed", () => {
    expect(q("q=laptop").search).toBe("laptop");
    expect(q("q=%20%20laptop%20freezing%20%20").search).toBe("laptop freezing");
  });

  it("keeps characters that mean something to a database as plain text", () => {
    expect(q(`q=${encodeURIComponent("100% sure_ \\ 'x'")}`).search).toBe("100% sure_ \\ 'x'");
  });

  it("accepts 100 characters (also when they are emoji) and refuses 101", () => {
    expect(q(`q=${"a".repeat(100)}`).search).toHaveLength(100);
    expect(q(`q=${encodeURIComponent("\u{1F600}".repeat(100))}`).search).toBe("\u{1F600}".repeat(100));
    expect(problems(`q=${"a".repeat(101)}`)).toEqual({ q: ["must be 1 to 100 characters"] });
  });

  it.each([["q="], ["q=%20%20"], ["q=%09"]])("refuses an empty search (%s)", (s) => {
    expect(problems(s)).toEqual({ q: ["must be 1 to 100 characters"] });
  });

  it.each([["q=a%00b"], ["q=a%0Ab"], ["q=a%1Fb"], ["q=a%7Fb"]])("refuses control characters (%s)", (s) => {
    expect(problems(s)).toEqual({ q: ["contains characters that are not allowed"] });
  });

  it("can be given only once, and goes with the other filters", () => {
    expect(problems("q=a&q=b")).toEqual({ q: ["can be given only once"] });
    expect(q("q=wifi&status=DONE&category=vpn&priority=LOW&limit=5")).toMatchObject({ search: "wifi", status: "DONE", categoryKey: "vpn", priority: "LOW", limit: 5 });
  });

  it("does not repeat the search text in an error", () => {
    expect(JSON.stringify(problems(`q=${"SECRET".repeat(30)}`))).not.toContain("SECRET");
  });
});

describe("parseInboxQuery (the approver's inbox)", () => {
  const inbox = (s: string) => parseInboxQuery(new URLSearchParams(s));
  const inboxProblems = (s: string): FieldErrors => {
    try {
      inbox(s);
    } catch (e) {
      return (e as AppError).fields!;
    }
    throw new Error("expected the query to be refused");
  };

  it("has the same defaults", () => {
    expect(inbox("")).toEqual({ limit: 20 });
  });

  it("accepts category, priority, limit and cursor", () => {
    const cursor = encodeCursor({ createdAt: new Date("2026-12-28T10:00:00.123Z"), id: "550e8400-e29b-41d4-a716-446655440000" });
    expect(inbox(`category=hardware&priority=HIGH&limit=7&cursor=${cursor}`)).toEqual({
      categoryKey: "hardware", priority: "HIGH", limit: 7, cursor: { createdAt: new Date("2026-12-28T10:00:00.123Z"), id: "550e8400-e29b-41d4-a716-446655440000" },
    });
  });

  it("does not accept a status filter: the inbox is always 'waiting for my approval'", () => {
    expect(inboxProblems("status=DONE")).toEqual({ status: ["is not a filter"] });
  });

  it("gives one clear message for a status, even when its value is also wrong", () => {
    expect(inboxProblems("status=nope")).toEqual({ status: ["is not a filter"] });
    expect(inboxProblems("status=A&status=B")).toEqual({ status: ["is not a filter"] });
  });

  it("applies the same checks as the ticket list", () => {
    expect(Object.keys(inboxProblems("priority=x&limit=0&category=A&typo=1&cursor=bad")).sort()).toEqual(["category", "cursor", "limit", "priority", "typo"]);
    expect(inboxProblems("limit=1&limit=2")).toEqual({ limit: ["can be given only once"] });
  });

  it("gives one clear message for a search, even when its value is also wrong", () => {
    expect(inboxProblems("q=")).toEqual({ q: ["is not a filter"] });
    expect(inboxProblems("q=a&q=b")).toEqual({ q: ["is not a filter"] });
  });

  it("does not accept a search either", () => {
    expect(inboxProblems("q=laptop")).toEqual({ q: ["is not a filter"] });
  });

  it("the ticket list still accepts a status (the two lists differ only in this)", () => {
    expect(parseListQuery(new URLSearchParams("status=DONE")).status).toBe("DONE");
  });
});
