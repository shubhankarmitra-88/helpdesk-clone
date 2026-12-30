/**
 * Ticket statuses (docs/product/PRD.md §3.7) and the groups the permission rules use.
 * The ticket table (step C3) and the state machine (step C4) must use these exact values.
 */
export const TICKET_STATUSES = [
  "WAITING_FOR_APPROVAL",
  "NEEDS_CHANGES",
  "APPROVED",
  "PENDING_ASSIGNMENT",
  "ASSIGNED",
  "BEING_WORKED_ON",
  "RESOLVED",
  "DONE",
  "WITHDRAWN",
  "REJECTED",
] as const;

export type TicketStatus = (typeof TICKET_STATUSES)[number];

// APPROVED is only a line in the history ("approved", then "routed"). The workflow moves a ticket from
// WAITING_FOR_APPROVAL straight to PENDING_ASSIGNMENT, so no ticket rests in APPROVED. The value stays because the
// reference site lists it as a status filter.

/** The requester may edit the request only in these states (PRD §3.8). Once work starts, editing closes. */
export const EDITABLE_STATUSES: ReadonlySet<TicketStatus> = new Set(["WAITING_FOR_APPROVAL", "PENDING_ASSIGNMENT", "NEEDS_CHANGES"]);

/** No more work is expected. Nudges, priority changes and withdrawal do not apply any more. */
export const TERMINAL_STATUSES: ReadonlySet<TicketStatus> = new Set(["RESOLVED", "DONE", "WITHDRAWN", "REJECTED"]);

export const isTerminal = (status: TicketStatus): boolean => TERMINAL_STATUSES.has(status);
