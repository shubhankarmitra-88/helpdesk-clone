import { describe, expect, it } from "vitest";
import { STAT_OF, foldStats } from "@/features/tickets/server/stats";
import { TICKET_STATUSES } from "@/features/tickets/server/workflow/status";

describe("which card counts which status", () => {
  it("has a decision for every status (a new status must be placed on purpose)", () => {
    expect(Object.keys(STAT_OF).sort()).toEqual([...TICKET_STATUSES].sort());
  });

  it("follows the reference site: everything after approval that is not finished counts as 'being worked on'", () => {
    expect(STAT_OF).toEqual({
      WAITING_FOR_APPROVAL: "waitingForApproval",
      NEEDS_CHANGES: null,
      APPROVED: "beingWorked",
      PENDING_ASSIGNMENT: "beingWorked",
      ASSIGNED: "beingWorked",
      BEING_WORKED_ON: "beingWorked",
      RESOLVED: "resolved",
      DONE: "resolved",
      WITHDRAWN: null,
      REJECTED: null,
    });
  });
});

describe("foldStats", () => {
  it("is zero for nothing", () => {
    expect(foldStats([])).toEqual({ waitingForApproval: 0, beingWorked: 0, resolved: 0 });
  });

  it("adds the statuses of one card together and leaves out the statuses of no card", () => {
    expect(
      foldStats([
        { status: "WAITING_FOR_APPROVAL", count: 2 },
        { status: "PENDING_ASSIGNMENT", count: 3 },
        { status: "ASSIGNED", count: 1 },
        { status: "BEING_WORKED_ON", count: 4 },
        { status: "RESOLVED", count: 5 },
        { status: "DONE", count: 6 },
        { status: "NEEDS_CHANGES", count: 100 },
        { status: "WITHDRAWN", count: 100 },
        { status: "REJECTED", count: 100 },
      ]),
    ).toEqual({ waitingForApproval: 2, beingWorked: 8, resolved: 11 });
  });
});
