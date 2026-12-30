import { describe, expect, it } from "vitest";
import { EDITABLE_STATUSES, isTerminal, TERMINAL_STATUSES, TICKET_STATUSES } from "@/features/tickets/server/workflow/status";

describe("ticket statuses", () => {
  it("are exactly the ten in the PRD", () => {
    expect([...TICKET_STATUSES]).toEqual([
      "WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED",
      "BEING_WORKED_ON", "RESOLVED", "DONE", "WITHDRAWN", "REJECTED",
    ]);
  });

  it("editable states are the three in PRD §3.8", () => {
    expect([...EDITABLE_STATUSES].sort()).toEqual(["NEEDS_CHANGES", "PENDING_ASSIGNMENT", "WAITING_FOR_APPROVAL"]);
  });

  it("terminal states are Resolved, Done, Withdrawn and Rejected", () => {
    expect([...TERMINAL_STATUSES].sort()).toEqual(["DONE", "REJECTED", "RESOLVED", "WITHDRAWN"]);
    expect(isTerminal("RESOLVED")).toBe(true);
    expect(isTerminal("BEING_WORKED_ON")).toBe(false);
  });

  it("no status is both editable and terminal, and both groups only hold real statuses", () => {
    for (const s of EDITABLE_STATUSES) expect(TERMINAL_STATUSES.has(s)).toBe(false);
    for (const s of [...EDITABLE_STATUSES, ...TERMINAL_STATUSES]) expect(TICKET_STATUSES).toContain(s);
  });
});
