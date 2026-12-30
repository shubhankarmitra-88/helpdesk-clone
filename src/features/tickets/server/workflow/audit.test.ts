import { describe, expect, it } from "vitest";
import { AUDIT_EVENT_TYPES } from "@/features/tickets/server/workflow/audit";

describe("audit event types", () => {
  it("are the fourteen events of the plan, in a stable order", () => {
    expect([...AUDIT_EVENT_TYPES]).toEqual([
      "CREATED", "EDITED", "STATUS_CHANGED", "APPROVED", "REJECTED", "CHANGES_REQUESTED", "ROUTED",
      "ASSIGNED", "REASSIGNED", "PRIORITY_CHANGED", "WITHDRAWN", "COMMENTED", "NUDGED", "ESCALATED",
    ]);
  });
});
