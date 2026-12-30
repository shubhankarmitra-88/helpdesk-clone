import { describe, expect, it } from "vitest";
import { AppError } from "@/shared/server/errors";
import {
  assertCan, can, canActAsApprover, GLOBAL_ACTIONS, isAssignable, TICKET_ACTIONS,
  type Action, type GlobalAction, type PolicyTicket, type PolicyUser, type TicketAction,
} from "@/shared/auth/policy";
import { TICKET_STATUSES, type TicketStatus } from "@/features/tickets/server/workflow/status";

// ---- the people ---------------------------------------------------------------------------------------------
// The ticket belongs to "req", needs approval from "mgr", and belongs to group "it".
const people = {
  owner: { id: "req", roles: ["REQUESTER"], groupId: null },
  ownerDelegate: { id: "req", roles: ["REQUESTER"], groupId: null, actingForApproverIds: ["mgr"] }, // the requester is also a delegate of the approver
  other: { id: "other", roles: ["REQUESTER"], groupId: null },
  approver: { id: "mgr", roles: ["APPROVER", "REQUESTER"], groupId: null },
  approverNoRole: { id: "mgr", roles: ["REQUESTER"], groupId: null }, // the chosen approver, but the APPROVER role was removed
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

const ticket = (status: TicketStatus, routed: boolean, extra: Partial<PolicyTicket> = {}): PolicyTicket => ({
  requesterId: "req", approverId: "mgr", groupId: "it", status, routed, watcherIds: ["watch"], ...extra,
});

const allowedFor = (action: TicketAction, t: PolicyTicket): Person[] =>
  everyone.filter((p) => can(people[p] as PolicyUser, action, t));

// ---- what each situation allows (written by hand, NOT computed from the rules) --------------------------------
const OWNERS: Person[] = ["owner", "ownerDelegate"];
const STAFF: Person[] = ["staff", "lead", "leadOnly"];
const LEADS: Person[] = ["lead", "leadOnly"];
const APPROVERS: Person[] = ["approver", "delegate"];
const NO_ONE: Person[] = [];

const VIEW_UNROUTED: Person[] = ["owner", "ownerDelegate", "approver", "approverNoRole", "delegate", "watcher", "admin"];
const VIEW_ROUTED: Person[] = [...VIEW_UNROUTED, ...STAFF];
const TALK_UNROUTED: Person[] = ["owner", "ownerDelegate", "approver", "approverNoRole", "delegate", "watcher"];
const TALK_ROUTED: Person[] = [...TALK_UNROUTED, ...STAFF];
const NUDGERS: Person[] = ["owner", "ownerDelegate", "watcher"];

type Expect = Record<TicketAction, Person[]>;

const waiting: Expect = {
  "ticket:view": VIEW_UNROUTED, "ticket:edit": OWNERS, "ticket:withdraw": OWNERS,
  "ticket:approve": APPROVERS, "ticket:reject": APPROVERS, "ticket:request_changes": APPROVERS,
  "ticket:assign": NO_ONE, "ticket:reassign": NO_ONE, "ticket:change_status": NO_ONE, "ticket:close": NO_ONE,
  "ticket:change_priority": OWNERS, "ticket:nudge": NUDGERS, "ticket:escalate": OWNERS,
  "comment:create_public": TALK_UNROUTED, "comment:create_internal": NO_ONE, "comment:view_internal": ["admin"],
  "attachment:add": TALK_UNROUTED,
};
const needsChanges: Expect = { ...waiting, "ticket:approve": NO_ONE, "ticket:reject": NO_ONE, "ticket:request_changes": NO_ONE };
const approvedNotRouted: Expect = { ...needsChanges, "ticket:edit": NO_ONE }; // APPROVED is not editable
const pending: Expect = {
  "ticket:view": VIEW_ROUTED, "ticket:edit": OWNERS, "ticket:withdraw": OWNERS,
  "ticket:approve": NO_ONE, "ticket:reject": NO_ONE, "ticket:request_changes": NO_ONE,
  "ticket:assign": STAFF, "ticket:reassign": LEADS, "ticket:change_status": STAFF, "ticket:close": NO_ONE,
  "ticket:change_priority": [...OWNERS, ...STAFF], "ticket:nudge": NUDGERS, "ticket:escalate": OWNERS,
  "comment:create_public": TALK_ROUTED, "comment:create_internal": STAFF, "comment:view_internal": [...STAFF, "admin"],
  "attachment:add": TALK_ROUTED,
};
const inProgress: Expect = { ...pending, "ticket:edit": NO_ONE }; // work started: editing closes
const finished: Expect = { ...inProgress, "attachment:add": NO_ONE, "ticket:withdraw": NO_ONE, "ticket:change_priority": NO_ONE, "ticket:nudge": NO_ONE, "ticket:escalate": NO_ONE };
const resolved: Expect = { ...finished, "ticket:close": OWNERS }; // only a RESOLVED ticket can be closed, and only by the requester
const closedNotRouted: Expect = {
  ...waiting, "ticket:edit": NO_ONE, "ticket:withdraw": NO_ONE, "ticket:approve": NO_ONE, "ticket:reject": NO_ONE,
  "ticket:request_changes": NO_ONE, "ticket:change_priority": NO_ONE, "ticket:nudge": NO_ONE, "ticket:escalate": NO_ONE, "attachment:add": NO_ONE,
};

const scenarios: { name: string; status: TicketStatus; routed: boolean; expected: Expect }[] = [
  { name: "waiting for approval", status: "WAITING_FOR_APPROVAL", routed: false, expected: waiting },
  { name: "needs changes", status: "NEEDS_CHANGES", routed: false, expected: needsChanges },
  { name: "approved, not yet routed", status: "APPROVED", routed: false, expected: approvedNotRouted },
  { name: "pending assignment", status: "PENDING_ASSIGNMENT", routed: true, expected: pending },
  { name: "assigned", status: "ASSIGNED", routed: true, expected: inProgress },
  { name: "being worked on", status: "BEING_WORKED_ON", routed: true, expected: inProgress },
  { name: "resolved", status: "RESOLVED", routed: true, expected: resolved },
  { name: "done", status: "DONE", routed: true, expected: finished },
  { name: "withdrawn after routing", status: "WITHDRAWN", routed: true, expected: finished },
  { name: "withdrawn before routing", status: "WITHDRAWN", routed: false, expected: closedNotRouted },
  { name: "rejected", status: "REJECTED", routed: false, expected: closedNotRouted },
];

describe("the permission matrix", () => {
  it("covers every status and every ticket action (add a rule, add a row here)", () => {
    expect(new Set(scenarios.map((s) => s.status))).toEqual(new Set(TICKET_STATUSES));
    for (const s of scenarios) expect(Object.keys(s.expected).sort()).toEqual([...TICKET_ACTIONS].sort());
  });

  describe.each(scenarios)("ticket is $name", ({ status, routed, expected }) => {
    it.each(TICKET_ACTIONS)("%s", (action) => {
      expect(allowedFor(action, ticket(status, routed))).toEqual(expected[action].sort((a, b) => everyone.indexOf(a) - everyone.indexOf(b)));
    });
  });
});

describe("global actions", () => {
  const who = (action: GlobalAction) => everyone.filter((p) => can(people[p] as PolicyUser, action));

  it("ticket:create needs the REQUESTER role", () => {
    expect(who("ticket:create")).toEqual(["owner", "ownerDelegate", "other", "approver", "approverNoRole", "delegate", "watcher", "admin"]);
  });
  it("queue:view is for resolvers and leads of any group", () => {
    expect(who("queue:view")).toEqual(["staff", "lead", "leadOnly", "staffOther", "leadOther"]);
  });
  it("approvals:view is for approvers, group leads (they approve as a fallback) and anyone acting for an approver", () => {
    expect(who("approvals:view")).toEqual(["ownerDelegate", "approver", "otherApprover", "delegate", "lead", "leadOnly", "leadOther"]);
  });
  it("admin:access is for admins only", () => {
    expect(who("admin:access")).toEqual(["admin"]);
  });
  it("covers every global action", () => {
    expect([...GLOBAL_ACTIONS].sort()).toEqual(["admin:access", "approvals:view", "queue:view", "ticket:create"]);
  });
});

describe("special cases", () => {
  const waitingTicket = ticket("WAITING_FOR_APPROVAL", false);

  it("a user with no roles can do nothing", () => {
    for (const a of GLOBAL_ACTIONS) expect(can(people.noRoles, a)).toBe(false);
    for (const t of [ticket("PENDING_ASSIGNMENT", true), waitingTicket]) for (const a of TICKET_ACTIONS) expect(can(people.noRoles, a, t)).toBe(false);
  });

  it("an inactive user is denied everything, whatever their roles", () => {
    for (const p of everyone) {
      const inactive: PolicyUser = { ...people[p], active: false };
      for (const a of GLOBAL_ACTIONS) expect(can(inactive, a), `${p} ${a}`).toBe(false);
      for (const t of [ticket("PENDING_ASSIGNMENT", true), waitingTicket]) for (const a of TICKET_ACTIONS) expect(can(inactive, a, t), `${p} ${a}`).toBe(false);
    }
  });

  it("a manager cannot approve their own request (self-approval)", () => {
    const manager: PolicyUser = { id: "req", roles: ["APPROVER", "REQUESTER"], groupId: null };
    const own = ticket("WAITING_FOR_APPROVAL", false, { approverId: "req" });
    for (const a of ["ticket:approve", "ticket:reject", "ticket:request_changes"] as const) expect(can(manager, a, own)).toBe(false);
    expect(can(manager, "ticket:view", own)).toBe(true);
  });

  it("nobody can approve a ticket that needs no approver", () => {
    const noApprover = ticket("WAITING_FOR_APPROVAL", false, { approverId: null });
    for (const p of everyone) expect(can(people[p] as PolicyUser, "ticket:approve", noApprover), p).toBe(false);
  });

  it("acting for a DIFFERENT approver grants nothing on this ticket", () => {
    const wrongDelegate: PolicyUser = { id: "del2", roles: ["REQUESTER"], groupId: null, actingForApproverIds: ["mgr2"] };
    expect(can(wrongDelegate, "ticket:view", waitingTicket)).toBe(false);
    expect(can(wrongDelegate, "ticket:approve", waitingTicket)).toBe(false);
  });

  it("an empty delegate list grants nothing", () => {
    expect(can({ id: "d", roles: ["REQUESTER"], groupId: null, actingForApproverIds: [] }, "ticket:approve", waitingTicket)).toBe(false);
  });

  it("staff of another group see nothing and do nothing, even when the ticket is routed", () => {
    const routed = ticket("PENDING_ASSIGNMENT", true);
    for (const p of ["staffOther", "leadOther"] as const) for (const a of TICKET_ACTIONS) expect(can(people[p], a, routed), `${p} ${a}`).toBe(false);
  });

  it("a user without a group never matches a ticket group", () => {
    const resolverNoGroup: PolicyUser = { id: "r", roles: ["RESOLVER", "LEAD"], groupId: null };
    const routed = ticket("PENDING_ASSIGNMENT", true);
    for (const a of TICKET_ACTIONS) expect(can(resolverNoGroup, a, routed), a).toBe(false);
  });

  it("works when the ticket has no watcher list", () => {
    const t: PolicyTicket = { requesterId: "req", approverId: "mgr", groupId: "it", status: "PENDING_ASSIGNMENT", routed: true };
    expect(can(people.watcher, "ticket:view", t)).toBe(false);
    expect(can(people.owner, "ticket:view", t)).toBe(true);
  });

  it("denies an unknown action and a ticket action without a ticket", () => {
    expect(can(people.admin, "ticket:delete_everything" as unknown as GlobalAction)).toBe(false);
    expect(can(people.admin, "constructor" as unknown as GlobalAction)).toBe(false);
    expect(can(people.admin, "toString" as unknown as GlobalAction)).toBe(false);
    expect((can as (u: PolicyUser, a: Action, t?: PolicyTicket) => boolean)(people.owner, "ticket:view")).toBe(false);
  });
});

describe("canActAsApprover (who can be chosen as the approver of a ticket)", () => {
  it("is true for an active user with the APPROVER or the LEAD role", () => {
    for (const p of ["approver", "otherApprover", "lead", "leadOnly", "leadOther"] as const) expect(canActAsApprover(people[p]), p).toBe(true);
  });

  it("is false for everyone else", () => {
    for (const p of ["owner", "other", "approverNoRole", "delegate", "watcher", "staff", "staffOther", "admin", "noRoles"] as const) expect(canActAsApprover(people[p]), p).toBe(false);
  });

  it("is false for an inactive user, whatever the roles", () => {
    expect(canActAsApprover({ ...people.approver, active: false })).toBe(false);
    expect(canActAsApprover({ ...people.lead, active: false })).toBe(false);
  });
});

describe("a group lead chosen as the fallback approver", () => {
  const fallback = ticket("WAITING_FOR_APPROVAL", false, { approverId: "la" }); // the lead "la" was chosen when the ticket was created
  const decide = ["ticket:approve", "ticket:reject", "ticket:request_changes"] as const;

  it("can see the ticket and decide, like a manager", () => {
    expect(can(people.lead, "ticket:view", fallback)).toBe(true);
    for (const a of decide) expect(can(people.lead, a, fallback), a).toBe(true);
  });

  it("is the only one: another lead, a resolver, the manager and the requester cannot", () => {
    for (const p of ["leadOnly", "leadOther", "staff", "approver", "owner", "admin", "other"] as const) {
      for (const a of decide) expect(can(people[p], a, fallback), `${p} ${a}`).toBe(false);
    }
  });

  it("cannot approve their own request (self-approval stays blocked)", () => {
    const own = ticket("WAITING_FOR_APPROVAL", false, { requesterId: "la", approverId: "la" });
    for (const a of decide) expect(can(people.lead, a, own), a).toBe(false);
  });

  it("loses the right when the LEAD role is removed", () => {
    for (const a of decide) expect(can({ ...people.lead, roles: ["REQUESTER"] }, a, fallback), a).toBe(false);
  });
});

describe("isAssignable (who may receive a ticket)", () => {
  const routed = ticket("PENDING_ASSIGNMENT", true);
  it("is true for resolvers and leads of the ticket's own group", () => {
    for (const p of ["staff", "lead", "leadOnly"] as const) expect(isAssignable(people[p], routed), p).toBe(true);
  });

  it("is false for everyone else: other groups, requesters, approvers, admin, people with no role", () => {
    for (const p of ["staffOther", "leadOther", "owner", "approver", "delegate", "watcher", "admin", "noRoles", "other"] as const) expect(isAssignable(people[p], routed), p).toBe(false);
  });

  it("is false for an inactive user and for a user without a group", () => {
    expect(isAssignable({ ...people.staff, active: false }, routed)).toBe(false);
    expect(isAssignable({ id: "r", roles: ["RESOLVER"], groupId: null }, routed)).toBe(false);
  });

  it("does not depend on the ticket being routed yet", () => {
    expect(isAssignable(people.staff, ticket("WAITING_FOR_APPROVAL", false))).toBe(true);
  });
});

describe("assertCan", () => {
  const t = ticket("PENDING_ASSIGNMENT", true);
  const thrown = (fn: () => void): AppError => {
    try {
      fn();
    } catch (e) {
      return e as AppError;
    }
    throw new Error("expected assertCan to throw");
  };

  it("does nothing when allowed", () => {
    expect(() => assertCan(people.staff, "ticket:assign", t)).not.toThrow();
    expect(() => assertCan(people.admin, "admin:access")).not.toThrow();
  });

  it("answers 404 for a ticket the user cannot see, so its existence is not revealed", () => {
    const error = thrown(() => assertCan(people.other, "ticket:edit", t));
    expect(error).toBeInstanceOf(AppError);
    expect([error.code, error.status, error.message]).toEqual(["NOT_FOUND", 404, "Ticket not found"]);
  });

  it("answers the same 404 whatever the action, even a harmless one", () => {
    for (const a of TICKET_ACTIONS) expect(thrown(() => assertCan(people.other, a, t)).code, a).toBe("NOT_FOUND");
  });

  it("answers 403 when the user can see the ticket but may not do this", () => {
    const error = thrown(() => assertCan(people.watcher, "ticket:change_status", t));
    expect([error.code, error.status]).toEqual(["FORBIDDEN", 403]);
    expect(error.message).toBe("You are not allowed to do that.");
  });

  it("lets an admin see a ticket but not edit it (403, not 404)", () => {
    expect(thrown(() => assertCan(people.admin, "ticket:edit", t)).code).toBe("FORBIDDEN");
  });

  it("answers 403 for a forbidden global action", () => {
    expect(thrown(() => assertCan(people.owner, "admin:access")).code).toBe("FORBIDDEN");
    expect(thrown(() => assertCan(people.owner, "queue:view")).status).toBe(403);
  });

  it("throws a plain Error (a bug in the caller) when a ticket action gets no ticket", () => {
    const error = thrown(() => (assertCan as (u: PolicyUser, a: Action) => void)(people.owner, "ticket:view"));
    expect(error).not.toBeInstanceOf(AppError);
    expect(error.message).toMatch(/needs a ticket/);
  });

  it("never puts ticket details in the error", () => {
    const withSecret = ticket("PENDING_ASSIGNMENT", true, { requesterId: "secret-requester-id" });
    const error = thrown(() => assertCan(people.other, "ticket:view", withSecret));
    expect(JSON.stringify([error.message, error.code, error.fields])).not.toContain("secret-requester-id");
  });
});
