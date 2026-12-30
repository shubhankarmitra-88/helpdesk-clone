import { describe, expect, it } from "vitest";
import { TICKET_STATUSES } from "@/features/tickets/server/workflow/status";
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE, statusLine } from "@/features/tickets/lib/ticket-labels";

describe("status labels", () => {
  it("has a label and a tone for every status, and nothing else", () => {
    expect(Object.keys(STATUS_LABEL).sort()).toEqual([...TICKET_STATUSES].sort());
    expect(Object.keys(STATUS_TONE).sort()).toEqual([...TICKET_STATUSES].sort());
  });

  it("uses the names people know from the reference site", () => {
    expect(STATUS_LABEL).toEqual({
      WAITING_FOR_APPROVAL: "Waiting for Approval",
      NEEDS_CHANGES: "Needs Changes",
      APPROVED: "Approved",
      PENDING_ASSIGNMENT: "Pending Assignment",
      ASSIGNED: "Assigned",
      BEING_WORKED_ON: "Being Worked On",
      RESOLVED: "Resolved",
      DONE: "Done",
      WITHDRAWN: "Withdrawn",
      REJECTED: "Rejected",
    });
  });

  it("colors: waiting is yellow, work in progress is purple, good ends are green, bad ends are red, withdrawn is grey", () => {
    expect(STATUS_TONE).toEqual({
      WAITING_FOR_APPROVAL: "yellow",
      NEEDS_CHANGES: "red",
      APPROVED: "green",
      PENDING_ASSIGNMENT: "yellow",
      ASSIGNED: "purple",
      BEING_WORKED_ON: "purple",
      RESOLVED: "green",
      DONE: "green",
      WITHDRAWN: "gray",
      REJECTED: "red",
    });
  });
});

describe("priority labels", () => {
  it("has the four priorities, with the reference colors (High is red)", () => {
    expect(PRIORITY_LABEL).toEqual({ LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" });
    expect(PRIORITY_TONE).toEqual({ LOW: "gray", MEDIUM: "yellow", HIGH: "red", CRITICAL: "red" });
  });
});

describe("statusLine (the sentence under the title)", () => {
  const people = { group: { name: "IT Help Desk" }, approver: { name: "Maya Manager" }, assignee: { name: "Sam Resolver" } };
  const line = (status: (typeof TICKET_STATUSES)[number], over: Partial<typeof people> | { approver: null } | { assignee: null } = {}) => statusLine({ status, ...people, ...over } as never);

  it.each([
    ["WAITING_FOR_APPROVAL", "Waiting for Maya Manager to approve"],
    ["NEEDS_CHANGES", "Sent back to you: update it and send it again"],
    ["APPROVED", "Approved"],
    ["PENDING_ASSIGNMENT", "With IT Help Desk, awaiting resolver"],
    ["ASSIGNED", "Assigned to Sam Resolver"],
    ["BEING_WORKED_ON", "Sam Resolver is working on it"],
    ["RESOLVED", "Resolved. Close it if it is fixed"],
    ["DONE", "Closed"],
    ["WITHDRAWN", "You withdrew this request"],
    ["REJECTED", "Rejected by Maya Manager"],
  ] as const)("%s: %s", (status, text) => {
    expect(line(status)).toBe(text);
  });

  it("has a sentence for every status", () => {
    for (const status of TICKET_STATUSES) expect(line(status).length, status).toBeGreaterThan(3);
  });

  it("does not fail when a person is missing", () => {
    expect(line("WAITING_FOR_APPROVAL", { approver: null })).toBe("Waiting for approval");
    expect(line("REJECTED", { approver: null })).toBe("Rejected");
    expect(line("ASSIGNED", { assignee: null })).toBe("With IT Help Desk");
    expect(line("BEING_WORKED_ON", { assignee: null })).toBe("Being worked on by IT Help Desk");
  });
});
