import type { BadgeTone } from "@/shared/ui/badge";
import type { TicketSummaryDto } from "@/features/tickets/server/dto";
import type { TicketStatus } from "@/features/tickets/server/workflow/status";

type Priority = TicketSummaryDto["priority"];

// `Record<TicketStatus, ...>` is the check: adding a status without a label or a color does not compile.
export const STATUS_LABEL: Record<TicketStatus, string> = {
  WAITING_FOR_APPROVAL: "Waiting for Approval",
  NEEDS_CHANGES: "Needs Changes",
  APPROVED: "Approved",
  PENDING_ASSIGNMENT: "Pending Assignment",
  ASSIGNED: "Assigned",
  BEING_WORKED_ON: "Being Worked On",
  RESOLVED: "Resolved",
  DONE: "Done",
  WITHDRAWN: "Withdrawn",
  REJECTED: "Rejected",
};

export const STATUS_TONE: Record<TicketStatus, BadgeTone> = {
  WAITING_FOR_APPROVAL: "yellow",
  NEEDS_CHANGES: "red",
  APPROVED: "green",
  PENDING_ASSIGNMENT: "yellow",
  ASSIGNED: "purple",
  BEING_WORKED_ON: "purple",
  RESOLVED: "green",
  DONE: "green",
  WITHDRAWN: "gray",
  REJECTED: "red",
};

export const PRIORITY_LABEL: Record<Priority, string> = { LOW: "Low", MEDIUM: "Medium", HIGH: "High", CRITICAL: "Critical" };
export const PRIORITY_TONE: Record<Priority, BadgeTone> = { LOW: "gray", MEDIUM: "yellow", HIGH: "red", CRITICAL: "red" };

type Line = Pick<TicketSummaryDto, "status" | "group" | "approver" | "assignee">;

/** The sentence under the title of a request: what is happening to it, and with whom. */
export function statusLine({ status, group, approver, assignee }: Line): string {
  switch (status) {
    case "WAITING_FOR_APPROVAL":
      return approver ? `Waiting for ${approver.name} to approve` : "Waiting for approval";
    case "NEEDS_CHANGES":
      return "Sent back to you: update it and send it again";
    case "APPROVED":
      return "Approved";
    case "PENDING_ASSIGNMENT":
      return `With ${group.name}, awaiting resolver`;
    case "ASSIGNED":
      return assignee ? `Assigned to ${assignee.name}` : `With ${group.name}`;
    case "BEING_WORKED_ON":
      return assignee ? `${assignee.name} is working on it` : `Being worked on by ${group.name}`;
    case "RESOLVED":
      return "Resolved. Close it if it is fixed";
    case "DONE":
      return "Closed";
    case "WITHDRAWN":
      return "You withdrew this request";
    case "REJECTED":
      return approver ? `Rejected by ${approver.name}` : "Rejected";
  }
}
