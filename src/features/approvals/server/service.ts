import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertCan, canActAsApprover, type PolicyUser } from "@/shared/auth/policy";
import { toApprovalItem, type ApprovalItemDto } from "@/features/approvals/server/dto";
import { parseDecisionBody, type DecisionKind } from "@/features/approvals/server/input";
import { AppError } from "@/shared/server/errors";
import { encodeCursor } from "@/features/tickets/server/cursor";
import type { TicketDto } from "@/features/tickets/server/dto";
import type { ListQuery } from "@/features/tickets/server/query";
import { loadTicketDto } from "@/features/tickets/server/service";
import { applyTransition } from "@/features/tickets/server/workflow/apply";
import type { TransitionEvent } from "@/features/tickets/server/workflow/transitions";

const CODE = /^TN-\d{6,}$/;

/**
 * An approver decides a request: approve, reject (reason required) or request changes (reason required).
 * This function only checks the input and calls applyTransition. The state machine decides everything else, in this order:
 * can the person see the ticket (404), may they do this (403), is the ticket in the right state (409), is the reason valid (400).
 * It returns the ticket as the API shows it.
 */
export async function decide(db: PrismaClient, actor: PolicyUser, code: string, kind: DecisionKind, body: Record<string, unknown>): Promise<TicketDto> {
  if (!CODE.test(code)) throw new AppError("NOT_FOUND", "Ticket not found");
  const input = parseDecisionBody(kind, body);
  const event: TransitionEvent = kind === "approve" ? { type: "approve" } : ({ type: kind, reason: input.reason } as TransitionEvent);
  await applyTransition(db, code, event, actor, { expectedVersion: input.expectedVersion });
  return loadTicketDto(db, code);
}

/**
 * The approver's inbox: requests that wait for my approval, the one waiting longest first.
 * "Mine" are the requests that were sent to me, and those of approvers who have handed their approvals to me right now.
 * The cursor carries the waiting time (in its createdAt field) and the id.
 */
export async function listApprovals(db: PrismaClient, actor: PolicyUser, query: ListQuery): Promise<{ items: ApprovalItemDto[]; nextCursor: string | null }> {
  assertCan(actor, "approvals:view");
  const approverIds = [...(canActAsApprover(actor) ? [actor.id] : []), ...(actor.actingForApproverIds ?? [])];

  const where: Prisma.TicketWhereInput = {
    status: "WAITING_FOR_APPROVAL",
    approverId: { in: approverIds },
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.categoryKey ? { category: { key: query.categoryKey } } : {}),
    ...(query.cursor ? { OR: [{ stepEnteredAt: { gt: query.cursor.createdAt } }, { stepEnteredAt: query.cursor.createdAt, id: { gt: query.cursor.id } }] } : {}),
  };

  const rows = await db.ticket.findMany({
    where,
    orderBy: [{ stepEnteredAt: "asc" }, { id: "asc" }],
    take: query.limit + 1,
    select: {
      id: true, code: true, title: true, priority: true, createdAt: true, stepEnteredAt: true,
      category: { select: { key: true, name: true } }, subCategory: { select: { key: true, name: true } }, requester: { select: { name: true } },
    },
  });

  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toApprovalItem),
    nextCursor: rows.length > query.limit && last ? encodeCursor({ createdAt: last.stepEnteredAt, id: last.id }) : null,
  };
}
