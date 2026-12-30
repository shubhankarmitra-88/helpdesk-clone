import { describe, expect, it } from "vitest";
import { toTicketDto, toTicketSummary } from "@/features/tickets/server/dto";

const row = {
  code: "TN-000028", title: "Laptop keeps freezing", description: "It freezes.", priority: "HIGH", status: "PENDING_ASSIGNMENT", version: 3,
  extra: { itemName: "MacBook Pro", justification: "AI tools", urgency: "standard" },
  createdAt: new Date("2026-12-07T09:58:00.000Z"), updatedAt: new Date("2026-12-08T16:48:00.123Z"), stepEnteredAt: new Date("2026-12-08T16:48:00.123Z"), resolvedAt: null,
  category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
  requester: { name: "Shubhankar Mitra" }, approver: { name: "Rukmangadha PV" }, assignee: null, group: { name: "IT Help Desk" },
} as const;

describe("toTicketDto", () => {
  it("shows the public fields, with dates as ISO text and names instead of people", () => {
    expect(toTicketDto(row as never)).toEqual({
      code: "TN-000028", title: "Laptop keeps freezing", description: "It freezes.", priority: "HIGH", status: "PENDING_ASSIGNMENT", version: 3,
      extra: { itemName: "MacBook Pro", justification: "AI tools", urgency: "standard" },
      createdAt: "2026-12-07T09:58:00.000Z", updatedAt: "2026-12-08T16:48:00.123Z", stepEnteredAt: "2026-12-08T16:48:00.123Z", resolvedAt: null,
      category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
      requester: { name: "Shubhankar Mitra" }, approver: { name: "Rukmangadha PV" }, assignee: null, group: { name: "IT Help Desk" },
    });
  });

  it("writes resolvedAt when there is one, and null for a missing sub-category or approver", () => {
    const out = toTicketDto({ ...row, resolvedAt: new Date("2026-12-09T10:00:00.000Z"), subCategory: null, approver: null, assignee: { name: "Ira" } } as never);
    expect(out).toMatchObject({ resolvedAt: "2026-12-09T10:00:00.000Z", subCategory: null, approver: null, assignee: { name: "Ira" } });
  });

  it("never exposes ids, emails, the idempotency key, the route time or anything it was not asked to copy", () => {
    const leaky = { ...row, id: "uuid-1", requesterId: "u1", approverId: "u2", assigneeId: "u3", groupId: "g1", categoryId: "c1", subCategoryId: "s1", idempotencyKey: "secret-key", routedAt: new Date(), passwordHash: "x",
      requester: { name: "R", email: "r@x.test", id: "u1" }, approver: { name: "A", email: "a@x.test" }, group: { name: "G", id: "g1" } };
    const text = JSON.stringify(toTicketDto(leaky as never));
    for (const secret of ["uuid-1", "u1", "u2", "u3", "g1", "c1", "s1", "secret-key", "r@x.test", "a@x.test", "passwordHash", "routedAt", "idempotencyKey"]) expect(text, secret).not.toContain(secret);
  });

  it("keeps only text values of extra, and falls back to {} when it is not an object (a damaged row must not break the page)", () => {
    expect(toTicketDto({ ...row, extra: { a: "x", b: 5, c: null, d: { e: 1 }, f: ["g"] } } as never).extra).toEqual({ a: "x" });
    for (const extra of [null, "text", 5, [1, 2], true]) expect(toTicketDto({ ...row, extra } as never).extra, JSON.stringify(extra)).toEqual({});
  });

  it("turns into JSON without trouble", () => {
    expect(() => JSON.stringify(toTicketDto(row as never))).not.toThrow();
  });

  it("does not change the row it is given", () => {
    const copy = structuredClone({ ...row, createdAt: row.createdAt.toISOString() });
    toTicketDto(row as never);
    expect({ ...row, createdAt: row.createdAt.toISOString() }).toEqual(copy);
  });
});

describe("toTicketSummary (one line of a list)", () => {
  it("has no description and no extra fields", () => {
    expect(toTicketSummary(row as never)).toEqual({
      code: "TN-000028", title: "Laptop keeps freezing", priority: "HIGH", status: "PENDING_ASSIGNMENT",
      category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
      createdAt: "2026-12-07T09:58:00.000Z", updatedAt: "2026-12-08T16:48:00.123Z", stepEnteredAt: "2026-12-08T16:48:00.123Z",
      group: { name: "IT Help Desk" }, approver: { name: "Rukmangadha PV" }, assignee: null,
    });
  });

  it("shows the names of the group, the approver and the assignee (for the line under the title), and null when there is none", () => {
    const out = toTicketSummary({ ...row, approver: null, assignee: { name: "Ira", email: "ira@x.test", id: "u9" } } as never);
    expect(out.approver).toBeNull();
    expect(out.assignee).toEqual({ name: "Ira" });
    expect(JSON.stringify(out)).not.toContain("ira@x.test");
    expect(JSON.stringify(out)).not.toContain("u9");
  });

  it("never exposes ids or the description", () => {
    const text = JSON.stringify(toTicketSummary({ ...row, id: "uuid-1", requesterId: "u1", description: "SECRET DESCRIPTION", idempotencyKey: "k" } as never));
    for (const secret of ["uuid-1", "u1", "SECRET DESCRIPTION", "idempotencyKey"]) expect(text).not.toContain(secret);
  });

  it("is still a part of the full ticket (the full ticket is the summary plus more)", () => {
    expect(toTicketDto(row as never)).toMatchObject(toTicketSummary(row as never));
  });
});
