import { describe, expect, it } from "vitest";
import type { PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";
import { TICKET_STATUSES, type TicketStatus } from "@/features/tickets/server/workflow/status";
import { initialState, planTransition, TRANSITION_EVENTS, type TransitionEvent, type TransitionTicket } from "@/features/tickets/server/workflow/transitions";

// ---- the people (same cast as the permission matrix) --------------------------------------------------------
// The ticket belongs to "req", needs approval from "mgr", and belongs to group "it".
const people = {
  owner: { id: "req", roles: ["REQUESTER"], groupId: null },
  ownerDelegate: { id: "req", roles: ["REQUESTER"], groupId: null, actingForApproverIds: ["mgr"] },
  other: { id: "other", roles: ["REQUESTER"], groupId: null },
  approver: { id: "mgr", roles: ["APPROVER", "REQUESTER"], groupId: null },
  approverNoRole: { id: "mgr", roles: ["REQUESTER"], groupId: null },
  otherApprover: { id: "mgr2", roles: ["APPROVER"], groupId: null },
  delegate: { id: "del", roles: ["REQUESTER"], groupId: null, actingForApproverIds: ["mgr"] },
  watcher: { id: "watch", roles: ["REQUESTER"], groupId: null },
  staff: { id: "ra", roles: ["RESOLVER"], groupId: "it" },
  lead: { id: "la", roles: ["LEAD", "RESOLVER"], groupId: "it" },
  leadOnly: { id: "lb", roles: ["LEAD"], groupId: "it" },
  staffOther: { id: "rb", roles: ["RESOLVER"], groupId: "hr" },
  leadOther: { id: "lc", roles: ["LEAD", "RESOLVER"], groupId: "hr" },
  admin: { id: "adm", roles: ["ADMIN", "REQUESTER"], groupId: null },
  noRoles: { id: "x", roles: [], groupId: null },
} as const satisfies Record<string, PolicyUser>;
type Person = keyof typeof people;
const everyone = Object.keys(people) as Person[];

const NOW = new Date("2026-12-28T10:00:00.000Z");
const later = new Date("2026-12-28T11:30:00.000Z");

const ticket = (status: TicketStatus, routed: boolean, extra: Partial<TransitionTicket> = {}): TransitionTicket => ({
  id: "t-1", status, version: 4, requesterId: "req", approverId: "mgr", assigneeId: null, groupId: "it",
  routedAt: routed ? new Date("2026-12-27T09:00:00.000Z") : null, resolvedAt: null, watcherIds: ["watch"], ...extra,
});

// A valid person to hand a ticket to (resolved by the caller from the database).
const target = (p: Person = "staff"): PolicyUser => people[p];

const eventFor = (type: TransitionEvent["type"], assignee: string = "ra"): TransitionEvent => {
  switch (type) {
    case "reject": return { type, reason: "Not needed" };
    case "request_changes": return { type, reason: "Please add a cost centre" };
    case "reassign": return { type, assigneeId: assignee };
    case "edit": return { type, read: () => ({ title: "New", description: "d", extra: {} }) };
    default: return { type } as TransitionEvent;
  }
};

type Outcome = "ok" | "NOT_FOUND" | "INVALID_STATE" | "FORBIDDEN" | "VALIDATION";
function run(person: Person, event: TransitionEvent, t: TransitionTicket, ctx: { now?: Date; assignee?: PolicyUser | null } = {}): Outcome {
  try {
    planTransition(t, event, people[person] as PolicyUser, { now: ctx.now ?? NOW, assignee: ctx.assignee === undefined ? target() : ctx.assignee });
    return "ok";
  } catch (e) {
    if (e instanceof AppError) return e.code as Outcome;
    throw e;
  }
}
const planOf = (person: Person, event: TransitionEvent, t: TransitionTicket, assignee: PolicyUser | null = target()) =>
  planTransition(t, event, people[person] as PolicyUser, { now: NOW, assignee });
const errorOf = (person: Person, event: TransitionEvent, t: TransitionTicket, assignee: PolicyUser | null = target()): AppError => {
  try {
    planOf(person, event, t, assignee);
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected planTransition to throw");
};

// ---- the rules, by hand: from which statuses, and who may -----------------------------------------------------
const OWNERS: Person[] = ["owner", "ownerDelegate"];
const STAFF: Person[] = ["staff", "lead", "leadOnly"];
const LEADS: Person[] = ["lead", "leadOnly"];
const APPROVERS: Person[] = ["approver", "delegate"];
const OPEN: TicketStatus[] = ["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"];

const rules: Record<TransitionEvent["type"], { from: TicketStatus[]; by: Person[] }> = {
  approve: { from: ["WAITING_FOR_APPROVAL"], by: APPROVERS },
  reject: { from: ["WAITING_FOR_APPROVAL"], by: APPROVERS },
  request_changes: { from: ["WAITING_FOR_APPROVAL"], by: APPROVERS },
  resubmit: { from: ["NEEDS_CHANGES"], by: OWNERS },
  edit: { from: ["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "PENDING_ASSIGNMENT"], by: OWNERS },
  assign: { from: ["PENDING_ASSIGNMENT"], by: STAFF },
  reassign: { from: ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"], by: LEADS },
  start: { from: ["ASSIGNED"], by: STAFF },
  resolve: { from: ["ASSIGNED", "BEING_WORKED_ON"], by: STAFF },
  close: { from: ["RESOLVED"], by: OWNERS },
  withdraw: { from: OPEN, by: OWNERS },
};

const VIEW_UNROUTED: Person[] = ["owner", "ownerDelegate", "approver", "approverNoRole", "delegate", "watcher", "admin"];
const VIEW_ROUTED: Person[] = [...VIEW_UNROUTED, ...STAFF];

const scenarios: { name: string; status: TicketStatus; routed: boolean }[] = [
  { name: "waiting for approval", status: "WAITING_FOR_APPROVAL", routed: false },
  { name: "needs changes", status: "NEEDS_CHANGES", routed: false },
  { name: "approved (not routed yet)", status: "APPROVED", routed: false },
  { name: "pending assignment", status: "PENDING_ASSIGNMENT", routed: true },
  { name: "assigned", status: "ASSIGNED", routed: true },
  { name: "being worked on", status: "BEING_WORKED_ON", routed: true },
  { name: "resolved", status: "RESOLVED", routed: true },
  { name: "done", status: "DONE", routed: true },
  { name: "withdrawn after routing", status: "WITHDRAWN", routed: true },
  { name: "withdrawn before routing", status: "WITHDRAWN", routed: false },
  { name: "rejected", status: "REJECTED", routed: false },
];

describe("the transition matrix: every status x event x person", () => {
  it("covers every event and every status", () => {
    expect([...TRANSITION_EVENTS].sort()).toEqual(Object.keys(rules).sort());
    expect(new Set(scenarios.map((s) => s.status))).toEqual(new Set(TICKET_STATUSES));
  });

  describe.each(scenarios)("ticket is $name", ({ status, routed }) => {
    it.each(TRANSITION_EVENTS)("%s", (type) => {
      const viewers = routed ? VIEW_ROUTED : VIEW_UNROUTED;
      const rule = rules[type];
      const t = ticket(status, routed, { assigneeId: status === "ASSIGNED" || status === "BEING_WORKED_ON" ? "ra" : null });
      for (const person of everyone) {
        const expected: Outcome = !viewers.includes(person) ? "NOT_FOUND" : !rule.from.includes(status) ? "INVALID_STATE" : rule.by.includes(person) ? "ok" : "FORBIDDEN";
        // For reassign the target is a different person than the current assignee, so the target is never the reason for a failure.
        expect(run(person, eventFor(type, "lb"), t, { assignee: target("leadOnly") }), `${person} / ${type} / ${status}`).toBe(expected);
      }
    });
  });
});

describe("order of the errors", () => {
  it("answers 404 before anything else, so a hidden ticket reveals nothing (not even its status)", () => {
    expect(errorOf("other", eventFor("approve"), ticket("DONE", true)).code).toBe("NOT_FOUND");
    expect(errorOf("staffOther", eventFor("approve"), ticket("WAITING_FOR_APPROVAL", false)).code).toBe("NOT_FOUND");
    expect(errorOf("other", { type: "reject", reason: "" }, ticket("WAITING_FOR_APPROVAL", false)).code).toBe("NOT_FOUND");
  });

  it("answers INVALID_STATE (409) before FORBIDDEN, for someone who can see the ticket", () => {
    expect(errorOf("approver", eventFor("approve"), ticket("PENDING_ASSIGNMENT", true)).code).toBe("INVALID_STATE");
    expect(errorOf("watcher", eventFor("approve"), ticket("PENDING_ASSIGNMENT", true)).code).toBe("INVALID_STATE");
  });

  it("answers FORBIDDEN (403) before VALIDATION: a person who may not act is not told about their input", () => {
    expect(errorOf("watcher", { type: "reject", reason: "" }, ticket("WAITING_FOR_APPROVAL", false)).code).toBe("FORBIDDEN");
    expect(errorOf("staff", { type: "reassign", assigneeId: "" }, ticket("ASSIGNED", true)).code).toBe("FORBIDDEN");
  });

  it("answers VALIDATION (400) last, for someone who may act", () => {
    expect(errorOf("approver", { type: "reject", reason: "" }, ticket("WAITING_FOR_APPROVAL", false)).code).toBe("VALIDATION");
  });

  it("uses fixed messages that never repeat ticket data", () => {
    expect(errorOf("watcher", eventFor("approve"), ticket("WAITING_FOR_APPROVAL", false, { requesterId: "secret-requester" })).message).toBe("You are not allowed to do that.");
    const invalid = errorOf("approver", eventFor("approve"), ticket("DONE", true, { requesterId: "secret-requester" }));
    expect(invalid.status).toBe(409);
    expect(JSON.stringify([invalid.message, invalid.fields])).not.toContain("secret-requester");
  });
});

describe("an event name that does not exist", () => {
  it.each([["approved"], [""], ["constructor"], ["toString"], ["__proto__"], ["hasOwnProperty"]])("is refused as a programming error, not run: %j", (type) => {
    expect(() => planTransition(ticket("WAITING_FOR_APPROVAL", false), { type } as never, people.approver, { now: NOW })).toThrow(/Unknown transition event/);
  });
});

describe("what each event does", () => {
  it("approve: goes straight to Pending Assignment, sets routedAt, and keeps the two history lines of the reference site", () => {
    const plan = planOf("approver", { type: "approve" }, ticket("WAITING_FOR_APPROVAL", false));
    expect(plan.to).toBe("PENDING_ASSIGNMENT");
    expect(plan.patch).toEqual({ status: "PENDING_ASSIGNMENT", stepEnteredAt: NOW, routedAt: NOW });
    expect(plan.audit).toEqual([
      { type: "APPROVED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "APPROVED" },
      { type: "ROUTED", fromStatus: "APPROVED", toStatus: "PENDING_ASSIGNMENT" },
    ]);
  });

  it("approve by a delegate is recorded the same way", () => {
    expect(planOf("delegate", { type: "approve" }, ticket("WAITING_FOR_APPROVAL", false)).to).toBe("PENDING_ASSIGNMENT");
  });

  it("reject: terminal, and the trimmed reason is in the history", () => {
    const plan = planOf("approver", { type: "reject", reason: "  Budget is frozen  " }, ticket("WAITING_FOR_APPROVAL", false));
    expect(plan.to).toBe("REJECTED");
    expect(plan.patch).toEqual({ status: "REJECTED", stepEnteredAt: NOW });
    expect(plan.audit).toEqual([{ type: "REJECTED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "REJECTED", diff: { reason: "Budget is frozen" } }]);
  });

  it("request_changes: back to the requester with the reason", () => {
    const plan = planOf("approver", { type: "request_changes", reason: "Add a cost centre" }, ticket("WAITING_FOR_APPROVAL", false));
    expect(plan.to).toBe("NEEDS_CHANGES");
    expect(plan.audit).toEqual([{ type: "CHANGES_REQUESTED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "NEEDS_CHANGES", diff: { reason: "Add a cost centre" } }]);
  });

  it("resubmit: the requester sends it back for approval", () => {
    const plan = planOf("owner", { type: "resubmit" }, ticket("NEEDS_CHANGES", false));
    expect(plan.to).toBe("WAITING_FOR_APPROVAL");
    expect(plan.patch).toEqual({ status: "WAITING_FOR_APPROVAL", stepEnteredAt: NOW });
    expect(plan.audit).toEqual([{ type: "STATUS_CHANGED", fromStatus: "NEEDS_CHANGES", toStatus: "WAITING_FOR_APPROVAL" }]);
  });

  it("assign: the person who picks it up becomes the assignee", () => {
    const plan = planOf("staff", { type: "assign" }, ticket("PENDING_ASSIGNMENT", true));
    expect(plan.to).toBe("ASSIGNED");
    expect(plan.patch).toEqual({ status: "ASSIGNED", stepEnteredAt: NOW, assigneeId: "ra" });
    expect(plan.audit).toEqual([{ type: "ASSIGNED", fromStatus: "PENDING_ASSIGNMENT", toStatus: "ASSIGNED", diff: { assignee: { from: null, to: "ra" } } }]);
  });

  it("assign by a lead assigns the lead (to give it to someone else, use reassign)", () => {
    expect(planOf("lead", { type: "assign" }, ticket("PENDING_ASSIGNMENT", true)).patch.assigneeId).toBe("la");
  });

  it("reassign from Pending Assignment: also moves the ticket to Assigned", () => {
    const plan = planOf("lead", { type: "reassign", assigneeId: "ra" }, ticket("PENDING_ASSIGNMENT", true), target("staff"));
    expect(plan.to).toBe("ASSIGNED");
    expect(plan.patch).toEqual({ status: "ASSIGNED", stepEnteredAt: NOW, assigneeId: "ra" });
    expect(plan.audit).toEqual([{ type: "REASSIGNED", fromStatus: "PENDING_ASSIGNMENT", toStatus: "ASSIGNED", diff: { assignee: { from: null, to: "ra" } } }]);
  });

  it.each(["ASSIGNED", "BEING_WORKED_ON"] as const)("reassign in %s: same status, new assignee, and the step timer is not reset", (status) => {
    const plan = planOf("lead", { type: "reassign", assigneeId: "ra" }, ticket(status, true, { assigneeId: "lb" }), target("staff"));
    expect(plan.to).toBe(status);
    expect(plan.patch).toEqual({ assigneeId: "ra" }); // no status, no stepEnteredAt
    expect(plan.audit).toEqual([{ type: "REASSIGNED", fromStatus: status, toStatus: status, diff: { assignee: { from: "lb", to: "ra" } } }]);
  });

  it("start: Assigned becomes Being worked on", () => {
    const plan = planOf("staff", { type: "start" }, ticket("ASSIGNED", true, { assigneeId: "ra" }));
    expect(plan.patch).toEqual({ status: "BEING_WORKED_ON", stepEnteredAt: NOW });
    expect(plan.audit).toEqual([{ type: "STATUS_CHANGED", fromStatus: "ASSIGNED", toStatus: "BEING_WORKED_ON" }]);
  });

  it.each(["ASSIGNED", "BEING_WORKED_ON"] as const)("resolve from %s: sets resolvedAt", (status) => {
    const plan = planOf("staff", { type: "resolve" }, ticket(status, true, { assigneeId: "ra" }));
    expect(plan.to).toBe("RESOLVED");
    expect(plan.patch).toEqual({ status: "RESOLVED", stepEnteredAt: NOW, resolvedAt: NOW });
    expect(plan.audit).toEqual([{ type: "STATUS_CHANGED", fromStatus: status, toStatus: "RESOLVED" }]);
  });

  it("close: the requester confirms a resolved ticket", () => {
    const plan = planOf("owner", { type: "close" }, ticket("RESOLVED", true, { resolvedAt: later }));
    expect(plan.patch).toEqual({ status: "DONE", stepEnteredAt: NOW });
    expect(plan.audit).toEqual([{ type: "STATUS_CHANGED", fromStatus: "RESOLVED", toStatus: "DONE" }]);
  });

  it.each(OPEN)("withdraw from %s", (status) => {
    const plan = planOf("owner", { type: "withdraw" }, ticket(status, ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"].includes(status)));
    expect(plan.to).toBe("WITHDRAWN");
    expect(plan.patch).toEqual({ status: "WITHDRAWN", stepEnteredAt: NOW });
    expect(plan.audit).toEqual([{ type: "WITHDRAWN", fromStatus: status, toStatus: "WITHDRAWN" }]);
  });

  it("uses the time it is given for every date it sets", () => {
    const plan = planTransition(ticket("ASSIGNED", true, { assigneeId: "ra" }), { type: "resolve" }, people.staff, { now: later, assignee: null });
    expect(plan.patch.stepEnteredAt).toBe(later);
    expect(plan.patch.resolvedAt).toBe(later);
  });

  it("never changes the ticket it is given", () => {
    const t = ticket("WAITING_FOR_APPROVAL", false);
    const copy = structuredClone(t);
    planOf("approver", { type: "approve" }, t);
    expect(t).toEqual(copy);
  });

  it("never writes ticket text into the history (only ids, statuses and the reason)", () => {
    const plan = planOf("approver", { type: "reject", reason: "no" }, ticket("WAITING_FOR_APPROVAL", false));
    expect(Object.keys(plan.audit[0].diff ?? {})).toEqual(["reason"]);
  });
});

describe("the reason of a rejection or a request for changes", () => {
  const reject = (reason: unknown) => errorOf("approver", { type: "reject", reason } as TransitionEvent, ticket("WAITING_FOR_APPROVAL", false));

  it.each([[""], ["   "], ["\n\t "], [undefined], [null], [5], [["x"]], [{}]])("is required: %j", (reason) => {
    const error = reject(reason);
    expect(error.code).toBe("VALIDATION");
    expect(error.fields).toEqual({ reason: [typeof reason === "string" || reason == null ? "is required" : "must be text"] });
  });

  it("allows 1 to 1000 characters after trimming, and rejects 1001", () => {
    expect(run("approver", { type: "reject", reason: "x" }, ticket("WAITING_FOR_APPROVAL", false))).toBe("ok");
    expect(run("approver", { type: "reject", reason: "x".repeat(1000) }, ticket("WAITING_FOR_APPROVAL", false))).toBe("ok");
    expect(run("approver", { type: "reject", reason: `  ${"x".repeat(1000)}  ` }, ticket("WAITING_FOR_APPROVAL", false))).toBe("ok");
    expect(reject("x".repeat(1001)).fields).toEqual({ reason: ["must be at most 1000 characters"] });
  });

  it("rejects control characters (a NUL cannot be stored)", () => {
    expect(reject("a\u0000b").fields).toEqual({ reason: ["contains characters that are not allowed"] });
  });

  it("applies to request_changes in the same way", () => {
    expect(errorOf("approver", { type: "request_changes", reason: "" }, ticket("WAITING_FOR_APPROVAL", false)).fields).toEqual({ reason: ["is required"] });
  });

  it("never repeats what was sent", () => {
    expect(JSON.stringify(reject("SECRET-VALUE-123".repeat(100)).fields)).not.toContain("SECRET-VALUE-123");
  });
});

describe("who a ticket can be reassigned to", () => {
  const reassign = (assignee: PolicyUser | null, current: string | null = null, status: TicketStatus = "PENDING_ASSIGNMENT") =>
    errorOf("lead", { type: "reassign", assigneeId: assignee?.id ?? "ra" }, ticket(status, true, { assigneeId: current }), assignee);

  it("needs a person that exists", () => {
    expect(reassign(null).fields).toEqual({ assigneeId: ["does not exist"] });
  });

  it("needs a resolver or lead of the ticket's group", () => {
    for (const p of ["staffOther", "leadOther", "owner", "approver", "admin", "noRoles"] as const) {
      expect(reassign(people[p]).fields, p).toEqual({ assigneeId: ["is not a resolver of this group"] });
    }
  });

  it("needs an active person", () => {
    expect(reassign({ ...people.staff, active: false }).fields).toEqual({ assigneeId: ["is not a resolver of this group"] });
  });

  it("refuses the person who already has it", () => {
    expect(reassign(people.staff, "ra", "ASSIGNED").fields).toEqual({ assigneeId: ["already has this ticket"] });
  });

  it("accepts a lead as the target, and the lead themselves", () => {
    expect(run("lead", { type: "reassign", assigneeId: "lb" }, ticket("ASSIGNED", true, { assigneeId: "ra" }), { assignee: people.leadOnly })).toBe("ok");
    expect(run("lead", { type: "reassign", assigneeId: "la" }, ticket("ASSIGNED", true, { assigneeId: "ra" }), { assignee: people.lead })).toBe("ok");
  });

  it("checks the target against the event's assigneeId, not against whoever the caller loaded", () => {
    expect(errorOf("lead", { type: "reassign", assigneeId: "ra" }, ticket("ASSIGNED", true, { assigneeId: null }), people.lead).fields).toEqual({ assigneeId: ["does not exist"] });
  });
});

describe("a ticket's first state", () => {
  it("waits for approval when the category needs it, and is not routed yet", () => {
    expect(initialState({ needsApproval: true }, NOW)).toEqual({
      status: "WAITING_FOR_APPROVAL", routedAt: null, stepEnteredAt: NOW,
      audit: [{ type: "CREATED", fromStatus: null, toStatus: "WAITING_FOR_APPROVAL" }],
    });
  });

  it("goes straight to its group when no approval is needed, and is routed now", () => {
    expect(initialState({ needsApproval: false }, NOW)).toEqual({
      status: "PENDING_ASSIGNMENT", routedAt: NOW, stepEnteredAt: NOW,
      audit: [{ type: "CREATED", fromStatus: null, toStatus: "PENDING_ASSIGNMENT" }],
    });
  });
});

describe("the shape of the whole machine", () => {
  // Which statuses can the machine reach from a new ticket, using only valid events?
  const next = (status: TicketStatus): TicketStatus[] =>
    TRANSITION_EVENTS.filter((type) => rules[type].from.includes(status)).map((type) => {
      const t = ticket(status, ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON", "RESOLVED", "DONE"].includes(status), { assigneeId: status === "ASSIGNED" || status === "BEING_WORKED_ON" ? "ra" : null });
      const actor = rules[type].by[0];
      return planOf(actor, eventFor(type, "lb"), t, target("leadOnly")).to;
    });

  const reachable = (start: TicketStatus): Set<TicketStatus> => {
    const seen = new Set<TicketStatus>([start]);
    const queue = [start];
    while (queue.length) {
      for (const to of next(queue.shift()!)) {
        if (seen.has(to)) continue;
        seen.add(to);
        queue.push(to);
      }
    }
    return seen;
  };

  it("reaches every status except APPROVED from a ticket waiting for approval (APPROVED is only a line in the history)", () => {
    expect([...reachable("WAITING_FOR_APPROVAL")].sort()).toEqual(TICKET_STATUSES.filter((s) => s !== "APPROVED").sort());
  });

  it("reaches the same from a ticket that needs no approval, except the approval states", () => {
    expect([...reachable("PENDING_ASSIGNMENT")].sort()).toEqual(["ASSIGNED", "BEING_WORKED_ON", "DONE", "PENDING_ASSIGNMENT", "RESOLVED", "WITHDRAWN"]);
  });

  it("has no way out of REJECTED, WITHDRAWN and DONE", () => {
    for (const s of ["REJECTED", "WITHDRAWN", "DONE"] as const) expect(next(s), s).toEqual([]);
  });

  it("leaves RESOLVED only through close", () => {
    expect(next("RESOLVED")).toEqual(["DONE"]);
  });

  it("lets only the requester or the approver side decide before routing, and only group staff after", () => {
    for (const type of ["approve", "reject", "request_changes"] as const) expect(rules[type].by).toEqual(APPROVERS);
    for (const type of ["assign", "start", "resolve"] as const) expect(rules[type].by).toEqual(STAFF);
  });
});

describe("edit", () => {
  const stored = { title: "Old", description: "abc", extra: { justification: "why", urgency: "standard" } };
  const edit = (values: Partial<typeof stored>): TransitionEvent => ({ type: "edit", read: () => ({ ...stored, ...values }) });
  const open = (status: TicketStatus) => ticket(status, status === "PENDING_ASSIGNMENT", stored);

  it("changes the fields, keeps the status, and records what changed with lengths for long texts", () => {
    const plan = planOf("owner", edit({ title: "Newer", description: "abcdef", extra: { justification: "why not", urgency: "standard" } }), open("PENDING_ASSIGNMENT"));
    expect(plan.to).toBe("PENDING_ASSIGNMENT");
    expect(plan.patch).toEqual({ title: "Newer", description: "abcdef", extra: { justification: "why not", urgency: "standard" } });
    expect(plan.audit).toEqual([
      { type: "EDITED", fromStatus: "PENDING_ASSIGNMENT", toStatus: "PENDING_ASSIGNMENT", diff: { title: { from: "Old", to: "Newer" }, description: { from: 3, to: 6 }, fields: ["justification"] } },
    ]);
  });
  it("counts an emoji as one character", () => {
    expect(planOf("owner", edit({ description: "a😀" }), open("WAITING_FOR_APPROVAL")).audit[0]!.diff).toEqual({ description: { from: 3, to: 2 } });
  });
  it("records a removed extra field", () => {
    expect(planOf("owner", edit({ extra: { urgency: "standard" } as never }), open("WAITING_FOR_APPROVAL")).audit[0]!.diff).toEqual({ fields: ["justification"] });
  });
  it("changes and records nothing when nothing is different", () => {
    const plan = planOf("owner", edit({}), open("WAITING_FOR_APPROVAL"));
    expect(plan).toEqual({ to: "WAITING_FOR_APPROVAL", patch: {}, audit: [] });
  });
  it("sends a returned request back for approval, with or without changes", () => {
    const plan = planOf("owner", edit({ title: "Newer" }), open("NEEDS_CHANGES"));
    expect(plan.to).toBe("WAITING_FOR_APPROVAL");
    expect(plan.patch).toMatchObject({ title: "Newer", status: "WAITING_FOR_APPROVAL", stepEnteredAt: NOW });
    expect(plan.audit.map((a) => [a.type, a.toStatus])).toEqual([["EDITED", "NEEDS_CHANGES"], ["STATUS_CHANGED", "WAITING_FOR_APPROVAL"]]);
    expect(planOf("owner", edit({}), open("NEEDS_CHANGES")).audit.map((a) => a.type)).toEqual(["STATUS_CHANGED"]);
  });
  it("reads the input only after the person and the status are accepted", () => {
    const read = () => {
      throw new Error("must not be read");
    };
    expect(run("other", { type: "edit", read }, open("WAITING_FOR_APPROVAL"))).toBe("NOT_FOUND");
    expect(run("owner", { type: "edit", read }, open("NEEDS_CHANGES" as TicketStatus) && ticket("ASSIGNED", true))).toBe("INVALID_STATE");
    expect(run("approver", { type: "edit", read }, open("WAITING_FOR_APPROVAL"))).toBe("FORBIDDEN");
  });
});
