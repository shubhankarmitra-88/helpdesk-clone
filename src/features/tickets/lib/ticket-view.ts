import { STATUS_LABEL } from "@/features/tickets/lib/ticket-labels";
import type { AuditEventType } from "@/features/tickets/server/workflow/audit";
import type { TicketStatus } from "@/features/tickets/server/workflow/status";

/** The words and the progress steps of the ticket page. No database, so it is tested directly. */

export type StepState = "done" | "current" | "upcoming" | "stopped";
export type Step = { label: string; state: StepState };

type StepTicket = { status: TicketStatus; approver: { name: string } | null; group: { name: string } };

// Where each status is: the number of finished steps. A request with approval has: submitted, approval, work, done.
// `Record<TicketStatus, ...>` is the check: a new status without a place does not compile.
const REACHED: Record<TicketStatus, "approval" | "work" | "closing" | "closed"> = {
  WAITING_FOR_APPROVAL: "approval",
  NEEDS_CHANGES: "approval",
  REJECTED: "approval",
  WITHDRAWN: "approval", // or "work", when it was approved first (see below)
  APPROVED: "work",
  PENDING_ASSIGNMENT: "work",
  ASSIGNED: "work",
  BEING_WORKED_ON: "work",
  RESOLVED: "closing",
  DONE: "closed",
};

export function stepsFor({ status, approver, group }: StepTicket, approved: boolean): Step[] {
  const names = ["Submitted", ...(approver ? [`With ${approver.name}`] : []), `${group.name} works on it`, "Done"];
  const work = names.length - 2;
  const stage = status === "WITHDRAWN" && approved ? "work" : REACHED[status];
  const current = { approval: 1, work, closing: work + 1, closed: names.length }[stage];
  const stopped = status === "REJECTED" || status === "WITHDRAWN";
  return names.map((label, i) => ({ label, state: i < current ? "done" : i > current ? "upcoming" : stopped ? "stopped" : "current" }));
}

// The company works in India time (the reference site shows IST). A server's own time zone must not decide this.
const WHEN = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });

export function formatWhen(iso: string): string {
  const part = new Map(WHEN.formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${part.get("day")} ${part.get("month")} ${part.get("year")}, ${part.get("hour")}:${part.get("minute")} ${part.get("dayPeriod")?.toUpperCase()} IST`;
}

export type TimelineEntry = {
  id: string;
  type: AuditEventType;
  at: string;
  /** Null for an event the system made. */
  actor: string | null;
  toStatus: TicketStatus | null;
  reason: string | null;
  assignee: string | null;
  changes: { field: string; from: string; to: string }[];
  /** Labels of other fields that changed. */
  changed: string[];
  byTeamLead: boolean;
  /** Approved with the link of an email, without sign-in. */
  viaEmail?: boolean;
};

const SENTENCE: Record<AuditEventType, (who: string, e: TimelineEntry, group: string) => string> = {
  CREATED: (who) => `${who} submitted the request`,
  EDITED: (who) => `${who} edited the request`,
  STATUS_CHANGED: (who, e) => `${who} changed the status${e.toStatus ? ` to ${STATUS_LABEL[e.toStatus]}` : ""}`,
  APPROVED: (who) => `${who} approved the request`,
  REJECTED: (who) => `${who} rejected the request`,
  CHANGES_REQUESTED: (who) => `${who} asked for changes`,
  ROUTED: (_who, _e, group) => `The request went to ${group}`,
  ASSIGNED: (who) => `${who} picked up the request`,
  REASSIGNED: (who, e) => `${who} assigned the request to ${e.assignee ?? "another person"}`,
  PRIORITY_CHANGED: (who) => `${who} changed the priority`,
  WITHDRAWN: (who) => `${who} withdrew the request`,
  COMMENTED: (who) => `${who} added a comment`,
  NUDGED: (who) => `${who} sent a reminder`,
  ESCALATED: (who) => `${who} escalated the request`,
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function timelineText(entry: TimelineEntry, group: string): { title: string; details: string[] } {
  return {
    title: SENTENCE[entry.type](entry.actor ?? "The system", entry, group),
    details: [
      ...(entry.reason ? [`Reason: ${entry.reason}`] : []),
      ...entry.changes.map((c) => `${capital(c.field)}: ${c.from} → ${c.to}`),
      ...(entry.changed.length > 0 ? [`Changed: ${entry.changed.join(", ")}`] : []),
      ...(entry.viaEmail ? ["Approved from the link in the email, without sign-in."] : []),
      ...(entry.byTeamLead ? ["The team lead approves this request, because no manager can."] : []),
    ],
  };
}
