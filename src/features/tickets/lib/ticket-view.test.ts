import { describe, expect, it } from "vitest";
import { formatWhen, stepsFor, timelineText, type TimelineEntry } from "@/features/tickets/lib/ticket-view";
import { TICKET_STATUSES } from "@/features/tickets/server/workflow/status";

const steps = (status: (typeof TICKET_STATUSES)[number], approver: string | null = "Maya", approved = false) =>
  stepsFor({ status, approver: approver ? { name: approver } : null, group: { name: "IT Help Desk" } }, approved).map((s) => `${s.label}:${s.state}`);

describe("stepsFor", () => {
  it("has four steps with approval, and three without", () => {
    expect(steps("WAITING_FOR_APPROVAL")).toEqual(["Submitted:done", "With Maya:current", "IT Help Desk works on it:upcoming", "Done:upcoming"]);
    expect(steps("PENDING_ASSIGNMENT", null)).toEqual(["Submitted:done", "IT Help Desk works on it:current", "Done:upcoming"]);
  });
  it.each([
    ["NEEDS_CHANGES", ["done", "current", "upcoming", "upcoming"]],
    ["APPROVED", ["done", "done", "current", "upcoming"]],
    ["PENDING_ASSIGNMENT", ["done", "done", "current", "upcoming"]],
    ["ASSIGNED", ["done", "done", "current", "upcoming"]],
    ["BEING_WORKED_ON", ["done", "done", "current", "upcoming"]],
    ["RESOLVED", ["done", "done", "done", "current"]],
    ["DONE", ["done", "done", "done", "done"]],
    ["REJECTED", ["done", "stopped", "upcoming", "upcoming"]],
  ] as const)("%s", (status, states) => {
    expect(steps(status).map((s) => s.split(":").at(-1))).toEqual(states);
  });
  it("stops a withdrawn request at the step it had reached", () => {
    expect(steps("WITHDRAWN").map((s) => s.split(":")[1])).toEqual(["done", "stopped", "upcoming", "upcoming"]);
    expect(steps("WITHDRAWN", "Maya", true).map((s) => s.split(":")[1])).toEqual(["done", "done", "stopped", "upcoming"]);
    expect(steps("WITHDRAWN", null).map((s) => s.split(":")[1])).toEqual(["done", "stopped", "upcoming"]);
  });
  it("has steps for every status", () => {
    for (const status of TICKET_STATUSES) expect(steps(status)).toHaveLength(4);
  });
});

describe("formatWhen", () => {
  it("shows India time as in the reference", () => {
    expect(formatWhen("2026-12-07T09:58:00.000Z")).toBe("07 Dec 2026, 03:28 PM IST");
    expect(formatWhen("2026-12-31T20:00:00.000Z")).toBe("01 Jan 2027, 01:30 AM IST");
  });
});

const entry = (over: Partial<TimelineEntry>): TimelineEntry => ({ id: "1", type: "CREATED", at: "2026-12-07T09:58:00.000Z", actor: "Rita", toStatus: null, reason: null, assignee: null, changes: [], changed: [], byTeamLead: false, ...over });

describe("timelineText", () => {
  it.each([
    [{ type: "CREATED" }, "Rita submitted the request"],
    [{ type: "APPROVED" }, "Rita approved the request"],
    [{ type: "REJECTED" }, "Rita rejected the request"],
    [{ type: "CHANGES_REQUESTED" }, "Rita asked for changes"],
    [{ type: "ROUTED" }, "The request went to IT Help Desk"],
    [{ type: "ASSIGNED" }, "Rita picked up the request"],
    [{ type: "REASSIGNED", assignee: "Ivan" }, "Rita assigned the request to Ivan"],
    [{ type: "EDITED" }, "Rita edited the request"],
    [{ type: "STATUS_CHANGED", toStatus: "RESOLVED" }, "Rita changed the status to Resolved"],
    [{ type: "WITHDRAWN" }, "Rita withdrew the request"],
    [{ type: "CREATED", actor: null }, "The system submitted the request"],
  ] as const)("%j", (over, text) => {
    expect(timelineText(entry(over), "IT Help Desk").title).toBe(text);
  });
  it("shows the reason, the changes and the fallback approver", () => {
    expect(timelineText(entry({ type: "REJECTED", reason: "No budget" }), "g").details).toEqual(["Reason: No budget"]);
    expect(timelineText(entry({ type: "EDITED", changes: [{ field: "description", from: "375 chars", to: "440 chars" }] }), "g").details).toEqual(["Description: 375 chars → 440 chars"]);
    expect(timelineText(entry({ type: "EDITED", changed: ["Urgency", "Item name"] }), "g").details).toEqual(["Changed: Urgency, Item name"]);
    expect(timelineText(entry({ byTeamLead: true }), "g").details).toEqual(["The team lead approves this request, because no manager can."]);
    expect(timelineText(entry({}), "g").details).toEqual([]);
  });
});
