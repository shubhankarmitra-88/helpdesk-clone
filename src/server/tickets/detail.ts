import type { PrismaClient } from "@/generated/prisma/client";
import type { TimelineEntry } from "@/lib/ticket-view";
import { can, type PolicyUser } from "@/server/auth/policy";
import { parseFieldSchema, type FieldDef } from "@/server/catalog/field-schema";
import type { TicketDto } from "@/server/tickets/dto";
import { getTicket } from "@/server/tickets/service";

/** Everything the ticket page shows. Names only: no ids, no e-mail addresses. */
export type TicketDetail = {
  ticket: TicketDto;
  /** The extra fields of the request type, with their labels. */
  fields: { label: string; value: string }[];
  timeline: TimelineEntry[];
  approved: boolean;
  /** The viewer may approve, reject or send back this request now. */
  canDecide: boolean;
  canEdit: boolean;
  canWithdraw: boolean;
  /** The definitions of the extra fields, for the edit form. */
  fieldDefs: FieldDef[];
  /** The request was sent to the viewer for approval (also after the decision). */
  isApprover: boolean;
};

const record = (v: unknown): Record<string, unknown> => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

// Only the changes of these ticket fields are shown. Anything else in a diff stays on the server.
const SHOWN_CHANGES = ["title", "description"];

function changesOf(diff: Record<string, unknown>): TimelineEntry["changes"] {
  return SHOWN_CHANGES.flatMap((field) => {
    const { from, to } = record(diff[field]);
    // A long text is stored as two lengths, not as the text itself.
    if (typeof from === "number" && typeof to === "number") return [{ field, from: `${from} chars`, to: `${to} chars` }];
    return typeof from === "string" && typeof to === "string" ? [{ field, from, to }] : [];
  });
}

/** Null when the stored description of the fields is damaged. */
function fieldsOf(schema: unknown): FieldDef[] | null {
  try {
    return parseFieldSchema(schema);
  } catch {
    return null;
  }
}

// A damaged description of the fields must not hide what the person wrote: it is shown under the stored names.
function labelled(fields: FieldDef[], extra: Record<string, string>): TicketDetail["fields"] {
  const known = fields.filter((f) => Object.hasOwn(extra, f.key));
  const shown = known.map((f) => ({ label: f.label, value: f.type === "select" ? (f.options.find((o) => o.value === extra[f.key])?.label ?? extra[f.key]!) : extra[f.key]! }));
  const names = new Set(known.map((f) => f.key));
  return [...shown, ...Object.entries(extra).filter(([key]) => !names.has(key)).map(([label, value]) => ({ label, value }))];
}

/** The permission check is getTicket: a ticket the person may not see is NOT_FOUND, and nothing else is read. */
export async function loadTicketDetail(db: PrismaClient, actor: PolicyUser, code: string): Promise<TicketDetail> {
  const ticket = await getTicket(db, actor, code);
  const row = await db.ticket.findUniqueOrThrow({
    where: { code },
    select: {
      requesterId: true,
      approverId: true,
      groupId: true,
      status: true,
      routedAt: true,
      category: { select: { fieldSchema: true } },
      // seq is the order of the history, never the time.
      auditEvents: { orderBy: { seq: "asc" }, select: { id: true, type: true, createdAt: true, toStatus: true, diff: true, actor: { select: { name: true } } } },
    },
  });

  const assigneeIds = row.auditEvents.flatMap((e) => {
    const to = record(record(e.diff).assignee).to;
    return typeof to === "string" ? [to] : [];
  });
  const people = assigneeIds.length ? await db.user.findMany({ where: { id: { in: assigneeIds } }, select: { id: true, name: true } }) : [];
  const names = new Map(people.map((p) => [p.id, p.name]));

  const defs = fieldsOf(row.category.fieldSchema);
  const labels = new Map((defs ?? []).map((f) => [f.key, f.label]));
  const changedFields = (v: unknown) => (Array.isArray(v) ? v.filter((k) => typeof k === "string").map((k) => labels.get(k) ?? k) : []);

  const timeline = row.auditEvents.map((e): TimelineEntry => {
    const diff = record(e.diff);
    const to = record(diff.assignee).to;
    return {
      id: e.id,
      type: e.type,
      at: e.createdAt.toISOString(),
      actor: e.actor?.name ?? null,
      toStatus: e.toStatus,
      reason: typeof diff.reason === "string" ? diff.reason : null,
      assignee: typeof to === "string" ? (names.get(to) ?? null) : null,
      changes: changesOf(diff),
      changed: changedFields(diff.fields),
      byTeamLead: diff.approverSource === "group_lead",
    };
  });

  const policyTicket = { requesterId: row.requesterId, approverId: row.approverId, groupId: row.groupId, status: row.status, routed: row.routedAt !== null };
  return {
    ticket,
    fields: labelled(defs ?? [], ticket.extra),
    fieldDefs: defs ?? [],
    canEdit: defs !== null && can(actor, "ticket:edit", policyTicket),
    canWithdraw: can(actor, "ticket:withdraw", policyTicket),
    timeline,
    approved: timeline.some((e) => e.type === "APPROVED"),
    canDecide: can(actor, "ticket:approve", policyTicket),
    isApprover: row.approverId === actor.id,
  };
}
