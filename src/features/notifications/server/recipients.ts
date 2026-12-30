import type { NotificationType } from "@/generated/prisma/client";
import type { TransitionEventType } from "@/features/tickets/server/workflow/transitions";
import type { TicketStatus } from "@/features/tickets/server/workflow/status";

/** Something that happened to a ticket. `from` and `to` are the status before and after. */
export type Change = {
  kind: TransitionEventType | "create" | "comment_public" | "comment_internal";
  actorId: string;
  requesterId: string;
  approverId: string | null;
  assigneeId: string | null;
  /** The resolvers and leads of the ticket's group. */
  staffIds: readonly string[];
  from: TicketStatus;
  to: TicketStatus;
};

export type Recipient = { userId: string; type: NotificationType };

const one = (userId: string | null, type: NotificationType): Recipient[] => (userId ? [{ userId, type }] : []);
const team = (c: Change): Recipient[] => c.staffIds.map((userId) => ({ userId, type: "NEW_IN_QUEUE" }));
const approver = (c: Change) => (c.to === "WAITING_FOR_APPROVAL" ? one(c.approverId, "APPROVAL_NEEDED") : []);
const sentBack = (c: Change) => (c.from === "NEEDS_CHANGES" ? approver(c) : []);

// Record<Change["kind"], ...>: a new event does not compile until someone decides who hears about it.
const RULES: Record<Change["kind"], (c: Change) => Recipient[]> = {
  create: (c) => (c.to === "WAITING_FOR_APPROVAL" ? approver(c) : team(c)),
  approve: (c) => [...one(c.requesterId, "APPROVED"), ...team(c)],
  reject: (c) => one(c.requesterId, "REJECTED"),
  request_changes: (c) => one(c.requesterId, "CHANGES_REQUESTED"),
  resubmit: sentBack,
  edit: sentBack,
  assign: (c) => one(c.requesterId, "PICKED_UP"),
  reassign: (c) => [...one(c.assigneeId, "ASSIGNED_TO_YOU"), ...one(c.requesterId, "PICKED_UP")],
  start: (c) => one(c.requesterId, "STARTED"),
  resolve: (c) => one(c.requesterId, "RESOLVED"),
  close: (c) => one(c.assigneeId, "CLOSED"),
  withdraw: (c) => [...one(c.assigneeId, "WITHDRAWN"), ...(c.from === "WAITING_FOR_APPROVAL" ? one(c.approverId, "WITHDRAWN") : [])],
  comment_public: (c) => [...one(c.requesterId, "COMMENT"), ...one(c.assigneeId, "COMMENT"), ...(c.to === "WAITING_FOR_APPROVAL" ? one(c.approverId, "COMMENT") : [])],
  comment_internal: (c) => one(c.assigneeId, "COMMENT"),
};

/** Who hears about it: never the person who did it, and each person once. Permissions are checked by the caller. */
export function recipientsFor(change: Change): Recipient[] {
  const seen = new Set([change.actorId]);
  return RULES[change.kind](change).filter((r) => !seen.has(r.userId) && seen.add(r.userId));
}
