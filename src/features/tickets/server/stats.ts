import type { TicketStatus } from "@/features/tickets/server/workflow/status";

/**
 * The three cards on the home page. Which status counts for which card follows the reference site: after approval and
 * until it is finished, a request counts as "being worked on", also while it waits for a resolver. Statuses that no card
 * shows (needs changes, withdrawn, rejected) are `null`: they are still in the list.
 * `Record<TicketStatus, ...>` is the check: a new status does not compile until someone places it.
 */
export type StatKey = "waitingForApproval" | "beingWorked" | "resolved";

export const STAT_OF: Record<TicketStatus, StatKey | null> = {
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
};

export type TicketStats = Record<StatKey, number>;

export function foldStats(counts: { status: TicketStatus; count: number }[]): TicketStats {
  const stats: TicketStats = { waitingForApproval: 0, beingWorked: 0, resolved: 0 };
  for (const { status, count } of counts) {
    const key = STAT_OF[status];
    if (key) stats[key] += count;
  }
  return stats;
}
