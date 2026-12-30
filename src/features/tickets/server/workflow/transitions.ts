import { can, isAssignable, type PolicyTicket, type PolicyUser, type TicketAction } from "@/shared/auth/policy";
import { countCharacters, hasForbiddenControlCharacters } from "@/features/catalog/server/validate";
import { AppError } from "@/shared/server/errors";
import type { AuditEventType } from "@/features/tickets/server/workflow/audit";
import type { TicketStatus } from "@/features/tickets/server/workflow/status";

/**
 * The ticket state machine. This file is the ONLY place that decides which status change is allowed, for whom,
 * and what it writes. `planTransition` is pure (no database): it either returns a plan or throws. `applyTransition`
 * (apply.ts) runs the plan in one database transaction.
 *
 * Lifecycle (docs/product/PRD.md section 4):
 *   WAITING_FOR_APPROVAL --approve--> PENDING_ASSIGNMENT --assign--> ASSIGNED --start--> BEING_WORKED_ON --resolve--> RESOLVED --close--> DONE
 *        |  ^                                                                  (resolve also works from ASSIGNED)
 *        |  +--resubmit-- NEEDS_CHANGES <--request_changes--+
 *        +--reject--> REJECTED                              (reassign changes the assignee; withdraw ends any open ticket)
 *
 * Order of the errors (a person never learns more than they may see):
 *   1. NOT_FOUND       the person cannot see the ticket
 *   2. INVALID_STATE   the event does not fit the ticket's status (409)
 *   3. FORBIDDEN       the person may not do it (403)
 *   4. VALIDATION      the input (reason, new assignee) is wrong (400)
 */

export const TRANSITION_EVENTS = ["approve", "reject", "request_changes", "resubmit", "edit", "assign", "reassign", "start", "resolve", "close", "withdraw"] as const;
export type TransitionEventType = (typeof TRANSITION_EVENTS)[number];

export type TransitionEvent =
  | { type: "approve" }
  | { type: "reject"; reason: string }
  | { type: "request_changes"; reason: string }
  | { type: "resubmit" }
  // `read` checks and returns the new values. It runs only after the person and the status are accepted.
  | { type: "edit"; read: () => TicketValues }
  | { type: "assign" } // pick the ticket up (the actor becomes the assignee)
  | { type: "reassign"; assigneeId: string } // a lead gives it to someone else
  | { type: "start" }
  | { type: "resolve" }
  | { type: "close" } // the requester confirms the problem is solved
  | { type: "withdraw" };

/** What the requester may change. */
export type TicketValues = { title: string; description: string; extra: Record<string, string> };

/** The parts of a ticket row the machine needs. */
export type TransitionTicket = {
  id: string;
  status: TicketStatus;
  version: number;
  requesterId: string;
  approverId: string | null;
  assigneeId: string | null;
  groupId: string;
  routedAt: Date | null;
  resolvedAt: Date | null;
  watcherIds?: readonly string[];
  title?: string;
  description?: string;
  extra?: unknown;
};

export type AuditDraft = { type: AuditEventType; fromStatus: TicketStatus | null; toStatus: TicketStatus | null; diff?: Record<string, unknown> };

/** Only the columns that change. `version` is not here: applyTransition adds one. */
export type TicketPatch = Partial<TicketValues> & { status?: TicketStatus; stepEnteredAt?: Date; routedAt?: Date; resolvedAt?: Date; assigneeId?: string | null };

export type TransitionPlan = { to: TicketStatus; patch: TicketPatch; audit: AuditDraft[] };

type Context = { ticket: TransitionTicket; actor: PolicyUser; now: Date; assignee: PolicyUser | null; policyTicket: PolicyTicket };

const fieldError = (field: string, message: string): never => {
  throw new AppError("VALIDATION", "Some fields are not valid.", { fields: { [field]: [message] } });
};

const MAX_REASON = 1000;

/** The reason for a rejection or a request for changes: text, 1 to 1000 characters after trimming, no control characters. */
function cleanReason(value: unknown): string {
  if (value === undefined || value === null) return fieldError("reason", "is required");
  if (typeof value !== "string") return fieldError("reason", "must be text");
  const reason = value.trim();
  if (reason === "") return fieldError("reason", "is required");
  if (hasForbiddenControlCharacters(reason)) return fieldError("reason", "contains characters that are not allowed");
  if (reason.length > MAX_REASON * 2 || countCharacters(reason) > MAX_REASON) return fieldError("reason", `must be at most ${MAX_REASON} characters`);
  return reason;
}

/** A change of status: sets the new status and restarts the step timer. */
const moveTo = (to: TicketStatus, now: Date): TicketPatch => ({ status: to, stepEnteredAt: now });

/** What changed. A long text is recorded as two lengths, never as the text itself. */
function editDiff(before: TransitionTicket, after: TicketValues): Record<string, unknown> {
  const old = (before.extra ?? {}) as Record<string, unknown>;
  const fields = [...new Set([...Object.keys(old), ...Object.keys(after.extra)])].filter((key) => old[key] !== after.extra[key]);
  return {
    ...(before.title !== after.title ? { title: { from: before.title, to: after.title } } : {}),
    ...(before.description !== after.description ? { description: { from: countCharacters(before.description ?? ""), to: countCharacters(after.description) } } : {}),
    ...(fields.length > 0 ? { fields } : {}),
  };
}

type Rule = {
  /** The event is valid only from these statuses. */
  from: readonly TicketStatus[];
  /** The permission it needs (decided in src/shared/auth/policy.ts). */
  action: TicketAction;
  plan: (c: Context, event: never) => TransitionPlan;
};

const RULES: Record<TransitionEventType, Rule> = {
  approve: {
    from: ["WAITING_FOR_APPROVAL"],
    action: "ticket:approve",
    // The ticket goes straight to its group, but the history keeps the two lines of the reference site.
    plan: ({ now }) => ({
      to: "PENDING_ASSIGNMENT",
      patch: { ...moveTo("PENDING_ASSIGNMENT", now), routedAt: now },
      audit: [
        { type: "APPROVED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "APPROVED" },
        { type: "ROUTED", fromStatus: "APPROVED", toStatus: "PENDING_ASSIGNMENT" },
      ],
    }),
  },

  reject: {
    from: ["WAITING_FOR_APPROVAL"],
    action: "ticket:reject",
    plan: ({ now }, event: Extract<TransitionEvent, { type: "reject" }>) => {
      const reason = cleanReason(event.reason);
      return { to: "REJECTED", patch: moveTo("REJECTED", now), audit: [{ type: "REJECTED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "REJECTED", diff: { reason } }] };
    },
  },

  request_changes: {
    from: ["WAITING_FOR_APPROVAL"],
    action: "ticket:request_changes",
    plan: ({ now }, event: Extract<TransitionEvent, { type: "request_changes" }>) => {
      const reason = cleanReason(event.reason);
      return { to: "NEEDS_CHANGES", patch: moveTo("NEEDS_CHANGES", now), audit: [{ type: "CHANGES_REQUESTED", fromStatus: "WAITING_FOR_APPROVAL", toStatus: "NEEDS_CHANGES", diff: { reason } }] };
    },
  },

  resubmit: {
    from: ["NEEDS_CHANGES"],
    action: "ticket:edit", // the requester may edit while changes are needed, and sends it back
    plan: ({ now }) => ({ to: "WAITING_FOR_APPROVAL", patch: moveTo("WAITING_FOR_APPROVAL", now), audit: [{ type: "STATUS_CHANGED", fromStatus: "NEEDS_CHANGES", toStatus: "WAITING_FOR_APPROVAL" }] }),
  },

  edit: {
    from: ["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "PENDING_ASSIGNMENT"],
    action: "ticket:edit",
    plan: ({ ticket, now }, event: Extract<TransitionEvent, { type: "edit" }>) => {
      const values = event.read();
      const diff = editDiff(ticket, values);
      const changed = Object.keys(diff).length > 0;
      const audit: AuditDraft[] = changed ? [{ type: "EDITED", fromStatus: ticket.status, toStatus: ticket.status, diff }] : [];
      // A returned request goes back to the approver with the same action, so nobody forgets the second step.
      if (ticket.status === "NEEDS_CHANGES") {
        audit.push({ type: "STATUS_CHANGED", fromStatus: "NEEDS_CHANGES", toStatus: "WAITING_FOR_APPROVAL" });
        return { to: "WAITING_FOR_APPROVAL", patch: { ...(changed ? values : {}), ...moveTo("WAITING_FOR_APPROVAL", now) }, audit };
      }
      return { to: ticket.status, patch: changed ? values : {}, audit };
    },
  },

  assign: {
    from: ["PENDING_ASSIGNMENT"],
    action: "ticket:assign",
    plan: ({ ticket, actor, now }) => ({
      to: "ASSIGNED",
      patch: { ...moveTo("ASSIGNED", now), assigneeId: actor.id },
      audit: [{ type: "ASSIGNED", fromStatus: "PENDING_ASSIGNMENT", toStatus: "ASSIGNED", diff: { assignee: { from: ticket.assigneeId, to: actor.id } } }],
    }),
  },

  reassign: {
    from: ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"],
    action: "ticket:reassign",
    plan: ({ ticket, now, assignee, policyTicket }, event: Extract<TransitionEvent, { type: "reassign" }>) => {
      if (!assignee || assignee.id !== event.assigneeId) return fieldError("assigneeId", "does not exist");
      if (!isAssignable(assignee, policyTicket)) return fieldError("assigneeId", "is not a resolver of this group");
      if (ticket.assigneeId === assignee.id) return fieldError("assigneeId", "already has this ticket");
      const diff = { assignee: { from: ticket.assigneeId, to: assignee.id } };
      if (ticket.status === "PENDING_ASSIGNMENT") {
        return { to: "ASSIGNED", patch: { ...moveTo("ASSIGNED", now), assigneeId: assignee.id }, audit: [{ type: "REASSIGNED", fromStatus: "PENDING_ASSIGNMENT", toStatus: "ASSIGNED", diff }] };
      }
      // Already being handled: only the person changes. The status and the step timer stay.
      return { to: ticket.status, patch: { assigneeId: assignee.id }, audit: [{ type: "REASSIGNED", fromStatus: ticket.status, toStatus: ticket.status, diff }] };
    },
  },

  start: {
    from: ["ASSIGNED"],
    action: "ticket:change_status",
    plan: ({ now }) => ({ to: "BEING_WORKED_ON", patch: moveTo("BEING_WORKED_ON", now), audit: [{ type: "STATUS_CHANGED", fromStatus: "ASSIGNED", toStatus: "BEING_WORKED_ON" }] }),
  },

  resolve: {
    from: ["ASSIGNED", "BEING_WORKED_ON"],
    action: "ticket:change_status",
    plan: ({ ticket, now }) => ({ to: "RESOLVED", patch: { ...moveTo("RESOLVED", now), resolvedAt: now }, audit: [{ type: "STATUS_CHANGED", fromStatus: ticket.status, toStatus: "RESOLVED" }] }),
  },

  close: {
    from: ["RESOLVED"],
    action: "ticket:close",
    plan: ({ now }) => ({ to: "DONE", patch: moveTo("DONE", now), audit: [{ type: "STATUS_CHANGED", fromStatus: "RESOLVED", toStatus: "DONE" }] }),
  },

  withdraw: {
    from: ["WAITING_FOR_APPROVAL", "NEEDS_CHANGES", "APPROVED", "PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"],
    action: "ticket:withdraw",
    plan: ({ ticket, now }) => ({ to: "WITHDRAWN", patch: moveTo("WITHDRAWN", now), audit: [{ type: "WITHDRAWN", fromStatus: ticket.status, toStatus: "WITHDRAWN" }] }),
  },
};

/** May this person do this to the ticket now? For showing buttons; planTransition checks again when they are used. */
export const allows = (type: TransitionEventType, ticket: PolicyTicket, actor: PolicyUser): boolean =>
  can(actor, "ticket:view", ticket) && RULES[type].from.includes(ticket.status) && can(actor, RULES[type].action, ticket);

/**
 * Decides what the event does to the ticket, or throws. It changes nothing and reads nothing from outside:
 * `ctx.assignee` is the user named by a `reassign` event, loaded by the caller (null when the id is unknown).
 */
export function planTransition(
  ticket: TransitionTicket,
  event: TransitionEvent,
  actor: PolicyUser,
  ctx: { now: Date; assignee?: PolicyUser | null },
): TransitionPlan {
  if (!Object.hasOwn(RULES, event.type)) throw new Error(`Unknown transition event: ${String(event.type)}`);
  const rule = RULES[event.type];

  const policyTicket: PolicyTicket = {
    requesterId: ticket.requesterId,
    approverId: ticket.approverId,
    groupId: ticket.groupId,
    status: ticket.status,
    routed: ticket.routedAt !== null,
    watcherIds: ticket.watcherIds,
  };

  if (!can(actor, "ticket:view", policyTicket)) throw new AppError("NOT_FOUND", "Ticket not found");
  if (!rule.from.includes(ticket.status)) throw new AppError("INVALID_STATE", "This action is not possible in the ticket's current state.");
  if (!can(actor, rule.action, policyTicket)) throw new AppError("FORBIDDEN", "You are not allowed to do that.");

  return rule.plan({ ticket, actor, now: ctx.now, assignee: ctx.assignee ?? null, policyTicket }, event as never);
}

/** The first state of a new ticket: it waits for approval, or goes straight to its group. */
export function initialState(category: { needsApproval: boolean }, now: Date) {
  const status: TicketStatus = category.needsApproval ? "WAITING_FOR_APPROVAL" : "PENDING_ASSIGNMENT";
  return {
    status,
    routedAt: category.needsApproval ? null : now,
    stepEnteredAt: now,
    audit: [{ type: "CREATED", fromStatus: null, toStatus: status }] satisfies AuditDraft[],
  };
}
