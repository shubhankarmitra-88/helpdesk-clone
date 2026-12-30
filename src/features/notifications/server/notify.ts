import type { Prisma } from "@/generated/prisma/client";
import { can, type PolicyTicket } from "@/shared/auth/policy";
import { recipientsFor, type Change } from "@/features/notifications/server/recipients";

/**
 * Writes the notifications of one change. Call it INSIDE the transaction of that change, after the change:
 * then both are stored or neither is. Only people who may see the ticket (and, for an internal note, may read
 * internal notes) get one.
 */
export async function notify(tx: Prisma.TransactionClient, ticketId: string, change: Pick<Change, "kind" | "actorId" | "from">, now: Date): Promise<void> {
  const t = await tx.ticket.findUniqueOrThrow({
    where: { id: ticketId },
    select: { requesterId: true, approverId: true, assigneeId: true, groupId: true, status: true, routedAt: true },
  });
  const ticket: PolicyTicket = { requesterId: t.requesterId, approverId: t.approverId, groupId: t.groupId, status: t.status, routed: t.routedAt !== null };
  const group = await tx.user.findMany({ where: { groupId: t.groupId, active: true }, select: { id: true, roles: true, groupId: true } });

  const recipients = recipientsFor({
    ...change,
    requesterId: t.requesterId,
    approverId: t.approverId,
    assigneeId: t.assigneeId,
    staffIds: group.filter((u) => can(u, "ticket:assign", ticket)).map((u) => u.id),
    to: t.status,
  });
  if (recipients.length === 0) return;

  const people = await tx.user.findMany({ where: { id: { in: recipients.map((r) => r.userId) }, active: true }, select: { id: true, roles: true, groupId: true } });
  const allowed = new Set(people.filter((u) => can(u, change.kind === "comment_internal" ? "comment:view_internal" : "ticket:view", ticket)).map((u) => u.id));
  await tx.notification.createMany({
    data: recipients
      .filter((r) => allowed.has(r.userId))
      // No email for the team queue: it would mail every resolver for every request. The bell shows it.
      .map((r) => ({ ...r, ticketId, createdAt: now, emailDueAt: r.type === "NEW_IN_QUEUE" ? null : now })),
  });
}
