import type { Role } from "@/generated/prisma/client";
import { AppError } from "@/shared/server/errors";
import { EDITABLE_STATUSES, isTerminal, type TicketStatus } from "@/features/tickets/server/workflow/status";

/**
 * The one place that decides who may do what (docs/engineering/TECH_DESIGN.md §4).
 * Routes, pages, server actions and assistant tools call can() / assertCan(). No role checks anywhere else.
 *
 * This file decides WHO. Whether a status change is valid (for example Pending Assignment -> Done)
 * belongs to the workflow state machine (step C4), except where the table below names a status.
 *
 * Decisions that go beyond the written design (see also TECH_DESIGN §4):
 * - A group's resolvers see a ticket only after it was routed to the group (`routed`). A request that still
 *   waits for the manager's approval can be sensitive.
 * - Admin is read-only on tickets: view, and read internal comments. Admin cannot approve, edit, assign or comment.
 * - A lead counts as group staff even without the RESOLVER role. Only a lead can reassign.
 * - The approver must still hold the APPROVER role (or the LEAD role, for the fallback approver chosen in C5). A delegate does not need it.
 * - Anyone who is inactive, or has no matching role, is denied. Unknown actions are denied.
 */

export type PolicyUser = {
  id: string;
  roles: readonly Role[];
  groupId: string | null;
  /** Defaults to true. The user loader already drops inactive users; this is a second line of defense. */
  active?: boolean;
  /** Ids of approvers who have handed their approvals to this user right now (computed from availability). */
  actingForApproverIds?: readonly string[];
};

/** The parts of a ticket the rules need. Kept structural so this file does not depend on the ticket table. */
export type PolicyTicket = {
  requesterId: string;
  /** The approver chosen when the ticket was created (a snapshot). Null when the category needs no approval. */
  approverId: string | null;
  groupId: string;
  status: TicketStatus;
  /** True once the ticket was routed to its group (approved, or no approval needed). It never goes back to false. */
  routed: boolean;
  watcherIds?: readonly string[];
};

export const GLOBAL_ACTIONS = ["ticket:create", "queue:view", "approvals:view", "admin:access"] as const;

export const TICKET_ACTIONS = [
  "ticket:view",
  "ticket:edit",
  "ticket:withdraw",
  "ticket:approve",
  "ticket:reject",
  "ticket:request_changes",
  "ticket:assign",
  "ticket:reassign",
  "ticket:change_status",
  "ticket:close",
  "ticket:change_priority",
  "ticket:nudge",
  "ticket:escalate",
  "comment:create_public",
  "comment:create_internal",
  "comment:view_internal",
  "attachment:add",
] as const;

export type GlobalAction = (typeof GLOBAL_ACTIONS)[number];
export type TicketAction = (typeof TICKET_ACTIONS)[number];
export type Action = GlobalAction | TicketAction;

// --- building blocks -------------------------------------------------------------------------------------

const has = (user: PolicyUser, ...roles: Role[]) => roles.some((role) => user.roles.includes(role));
const isActive = (user: PolicyUser) => user.active !== false;

const isOwner = (u: PolicyUser, t: PolicyTicket) => t.requesterId === u.id;
const isWatcher = (u: PolicyUser, t: PolicyTicket) => t.watcherIds?.includes(u.id) ?? false;
const isAdmin = (u: PolicyUser) => has(u, "ADMIN");

/** A resolver or lead of the ticket's own group. */
const isStaffOfGroup = (u: PolicyUser, t: PolicyTicket) => u.groupId !== null && u.groupId === t.groupId && has(u, "RESOLVER", "LEAD");
const isLeadOfGroup = (u: PolicyUser, t: PolicyTicket) => u.groupId !== null && u.groupId === t.groupId && has(u, "LEAD");

/** Routed tickets are visible to the group's staff. Before routing, they are not. */
const staffCanAct = (u: PolicyUser, t: PolicyTicket) => t.routed && isStaffOfGroup(u, t);

/** Sees the ticket because it is theirs to approve (the chosen approver, or someone acting for them). */
const isApproverForView = (u: PolicyUser, t: PolicyTicket) =>
  t.approverId !== null && (t.approverId === u.id || (u.actingForApproverIds?.includes(t.approverId) ?? false));

/** May decide the approval: never the requester, and only while the ticket waits for approval. */
const canDecideApproval = (u: PolicyUser, t: PolicyTicket) => {
  if (t.status !== "WAITING_FOR_APPROVAL") return false;
  if (isOwner(u, t)) return false; // self-approval is blocked, even for a delegate or a manager
  if (t.approverId === null) return false;
  // A group lead can be the chosen approver (the fallback when the requester has no valid manager).
  const isTheApprover = t.approverId === u.id && has(u, "APPROVER", "LEAD");
  const isTheDelegate = u.actingForApproverIds?.includes(t.approverId) ?? false;
  return isTheApprover || isTheDelegate;
};

const canView = (u: PolicyUser, t: PolicyTicket) =>
  isOwner(u, t) || isApproverForView(u, t) || isWatcher(u, t) || staffCanAct(u, t) || isAdmin(u);

/** People who take part in the conversation. Admin only reads. */
const isParticipant = (u: PolicyUser, t: PolicyTicket) =>
  isOwner(u, t) || isApproverForView(u, t) || isWatcher(u, t) || staffCanAct(u, t);

// --- the rules --------------------------------------------------------------------------------------------
// Record<Action, ...> makes the compiler fail when an action is added to the list without a rule.

const GLOBAL_RULES: Record<GlobalAction, (u: PolicyUser) => boolean> = {
  "ticket:create": (u) => has(u, "REQUESTER"),
  "queue:view": (u) => has(u, "RESOLVER", "LEAD"),
  "approvals:view": (u) => has(u, "APPROVER", "LEAD") || (u.actingForApproverIds?.length ?? 0) > 0,
  "admin:access": (u) => isAdmin(u),
};

const TICKET_RULES: Record<TicketAction, (u: PolicyUser, t: PolicyTicket) => boolean> = {
  "ticket:view": canView,
  "ticket:edit": (u, t) => isOwner(u, t) && EDITABLE_STATUSES.has(t.status),
  "ticket:withdraw": (u, t) => isOwner(u, t) && !isTerminal(t.status),
  "ticket:approve": canDecideApproval,
  "ticket:reject": canDecideApproval,
  "ticket:request_changes": canDecideApproval,
  "ticket:assign": staffCanAct, // pick a ticket up. Giving it to someone else is ticket:reassign.
  "ticket:reassign": (u, t) => t.routed && isLeadOfGroup(u, t),
  "ticket:change_status": staffCanAct,
  "ticket:close": (u, t) => isOwner(u, t) && t.status === "RESOLVED", // the requester confirms that the problem is solved
  "ticket:change_priority": (u, t) => !isTerminal(t.status) && (isOwner(u, t) || staffCanAct(u, t)),
  "ticket:nudge": (u, t) => !isTerminal(t.status) && (isOwner(u, t) || isWatcher(u, t)),
  "ticket:escalate": (u, t) => !isTerminal(t.status) && isOwner(u, t),
  "comment:create_public": isParticipant,
  "comment:create_internal": staffCanAct,
  "comment:view_internal": (u, t) => staffCanAct(u, t) || isAdmin(u),
  // Add a file, or remove your own. Everyone who may see the request may read its files (ticket:view).
  "attachment:add": (u, t) => !isTerminal(t.status) && isParticipant(u, t),
};

const isGlobalAction = (action: string): action is GlobalAction => Object.hasOwn(GLOBAL_RULES, action);
const isTicketAction = (action: string): action is TicketAction => Object.hasOwn(TICKET_RULES, action);

// --- public API -------------------------------------------------------------------------------------------

/** Is this user allowed to do this? Deny by default. */
export function can(user: PolicyUser, action: GlobalAction): boolean;
export function can(user: PolicyUser, action: TicketAction, ticket: PolicyTicket): boolean;
export function can(user: PolicyUser, action: Action, ticket?: PolicyTicket): boolean {
  if (!isActive(user)) return false;
  if (isGlobalAction(action)) return GLOBAL_RULES[action](user);
  if (isTicketAction(action)) {
    if (!ticket) return false; // a ticket rule without a ticket is a bug in the caller: deny
    return TICKET_RULES[action](user, ticket);
  }
  return false; // unknown action
}

/**
 * Can this user be chosen as the approver of a new ticket? An active user with the APPROVER role (a manager) or the
 * LEAD role (the group lead, used as the fallback when the requester has no valid manager).
 */
export function canActAsApprover(user: PolicyUser): boolean {
  return isActive(user) && has(user, "APPROVER", "LEAD");
}

/**
 * May this user be given the ticket? True for an active resolver or lead of the ticket's group.
 * The workflow asks this when a lead reassigns a ticket (role checks live in this file only).
 */
export function isAssignable(user: PolicyUser, ticket: PolicyTicket): boolean {
  return isActive(user) && isStaffOfGroup(user, ticket);
}

const FORBIDDEN_MESSAGE = "You are not allowed to do that.";

/**
 * Throws instead of returning false.
 * - A ticket the user cannot see is NOT_FOUND (404), so its existence is not revealed.
 * - A visible ticket with a forbidden action is FORBIDDEN (403).
 */
export function assertCan(user: PolicyUser, action: GlobalAction): void;
export function assertCan(user: PolicyUser, action: TicketAction, ticket: PolicyTicket): void;
export function assertCan(user: PolicyUser, action: Action, ticket?: PolicyTicket): void {
  if (isTicketAction(action)) {
    if (!ticket) throw new Error(`assertCan("${action}") needs a ticket`);
    if (!can(user, "ticket:view", ticket)) throw new AppError("NOT_FOUND", "Ticket not found");
    if (!can(user, action, ticket)) throw new AppError("FORBIDDEN", FORBIDDEN_MESSAGE);
    return;
  }
  if (!can(user, action as GlobalAction)) throw new AppError("FORBIDDEN", FORBIDDEN_MESSAGE);
}
