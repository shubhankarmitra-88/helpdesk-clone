import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertCan, type PolicyUser } from "@/shared/auth/policy";
import { encodeCursor } from "@/features/tickets/server/cursor";
import type { TicketDto } from "@/features/tickets/server/dto";
import type { ListQuery } from "@/features/tickets/server/query";

/** One line of the queue. Never shown: the description, the extra fields, ids, e-mail addresses. */
export type QueueItemDto = Pick<TicketDto, "code" | "title" | "priority" | "status" | "category" | "requester" | "assignee"> & {
  /** When the request reached the team. */
  routedAt: string;
};

/** The open requests of my group, the one that reached it first at the top. The cursor carries routedAt and the id. */
export async function listQueue(db: PrismaClient, actor: PolicyUser, query: ListQuery): Promise<{ items: QueueItemDto[]; nextCursor: string | null }> {
  assertCan(actor, "queue:view");
  if (!actor.groupId) return { items: [], nextCursor: null };

  const where: Prisma.TicketWhereInput = {
    groupId: actor.groupId,
    status: { in: ["PENDING_ASSIGNMENT", "ASSIGNED", "BEING_WORKED_ON"] },
    routedAt: { not: null },
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.categoryKey ? { category: { key: query.categoryKey } } : {}),
    ...(query.cursor ? { OR: [{ routedAt: { gt: query.cursor.createdAt } }, { routedAt: query.cursor.createdAt, id: { gt: query.cursor.id } }] } : {}),
  };

  const rows = await db.ticket.findMany({
    where,
    orderBy: [{ routedAt: "asc" }, { id: "asc" }],
    take: query.limit + 1,
    select: {
      id: true, code: true, title: true, priority: true, status: true, routedAt: true,
      category: { select: { key: true, name: true } }, requester: { select: { name: true } }, assignee: { select: { name: true } },
    },
  });

  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({ code: r.code, title: r.title, priority: r.priority, status: r.status, category: r.category, requester: r.requester, assignee: r.assignee, routedAt: r.routedAt!.toISOString() })),
    nextCursor: rows.length > query.limit && last?.routedAt ? encodeCursor({ createdAt: last.routedAt, id: last.id }) : null,
  };
}
