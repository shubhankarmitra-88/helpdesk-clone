import type { Priority, TicketStatus } from "@/generated/prisma/client";

/**
 * What the API shows of a ticket. Every field is copied by name, so a new column never leaks by accident.
 * Never shown: ids, e-mail addresses, the idempotency key, the routing time. The public id is the `code`.
 * `version` is shown so a client can send it back when it changes the ticket.
 */

type Named = { name: string };
type Keyed = { key: string; name: string };

/** The columns (and joined names) that the DTOs read. */
export type TicketRow = {
  code: string;
  title: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  version: number;
  extra: unknown;
  createdAt: Date;
  updatedAt: Date;
  stepEnteredAt: Date;
  resolvedAt: Date | null;
  category: Keyed;
  subCategory: Keyed | null;
  requester: Named;
  approver: Named | null;
  assignee: Named | null;
  group: Named;
};

export type TicketDto = {
  code: string;
  title: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  version: number;
  extra: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  stepEnteredAt: string;
  resolvedAt: string | null;
  category: Keyed;
  subCategory: Keyed | null;
  requester: Named;
  approver: Named | null;
  assignee: Named | null;
  group: Named;
};

export type TicketSummaryDto = Pick<TicketDto, "code" | "title" | "priority" | "status" | "category" | "subCategory" | "createdAt" | "updatedAt" | "stepEnteredAt" | "group" | "approver" | "assignee">;

/** What a list line reads: no description; only the names of the people who decide the line under the title. */
export type TicketSummaryRow = Pick<TicketRow, "code" | "title" | "priority" | "status" | "createdAt" | "updatedAt" | "stepEnteredAt" | "category" | "subCategory" | "group" | "approver" | "assignee">;

/** Only text values count. A damaged row must not break the page. */
function textOnly(extra: unknown): Record<string, string> {
  if (typeof extra !== "object" || extra === null || Array.isArray(extra)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(extra)) if (typeof value === "string") out[key] = value;
  return out;
}

const keyed = (c: Keyed): Keyed => ({ key: c.key, name: c.name });
const named = (n: Named): Named => ({ name: n.name });

export function toTicketSummary(row: TicketSummaryRow): TicketSummaryDto {
  return {
    code: row.code,
    title: row.title,
    priority: row.priority,
    status: row.status,
    category: keyed(row.category),
    subCategory: row.subCategory ? keyed(row.subCategory) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    stepEnteredAt: row.stepEnteredAt.toISOString(),
    group: named(row.group),
    approver: row.approver ? named(row.approver) : null,
    assignee: row.assignee ? named(row.assignee) : null,
  };
}

export function toTicketDto(row: TicketRow): TicketDto {
  return {
    ...toTicketSummary(row),
    description: row.description,
    version: row.version,
    extra: textOnly(row.extra),
    resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
    requester: named(row.requester),
  };
}
