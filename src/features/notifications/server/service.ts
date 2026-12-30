import type { NotificationType, PrismaClient } from "@/generated/prisma/client";
import { can, type PolicyUser } from "@/shared/auth/policy";
import { FieldErrorCollector } from "@/shared/server/errors";

export type NotificationDto = { id: string; type: NotificationType; code: string; title: string; createdAt: string; read: boolean };

/** The newest ones. Older ones stay in the database. */
const SHOWN = 30;

/** My notifications, newest first. One about a request that I can no longer see is left out. */
export async function listNotifications(db: PrismaClient, actor: PolicyUser): Promise<{ items: NotificationDto[]; unread: number }> {
  const rows = await db.notification.findMany({
    where: { userId: actor.id },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: SHOWN,
    include: { ticket: { select: { code: true, title: true, requesterId: true, approverId: true, groupId: true, status: true, routedAt: true } } },
  });
  const items = rows
    .filter(({ ticket }) => can(actor, "ticket:view", { ...ticket, routed: ticket.routedAt !== null }))
    .map((row) => ({ id: row.id, type: row.type, code: row.ticket.code, title: row.ticket.title, createdAt: row.createdAt.toISOString(), read: row.readAt !== null }));
  return { items, unread: items.filter((i) => !i.read).length };
}

/** Body: { ids: string[] } or { all: true }. Only my own are ever touched. */
export async function markRead(db: PrismaClient, actor: PolicyUser, body: Record<string, unknown>): Promise<void> {
  const errors = new FieldErrorCollector();
  const { ids, all, ...rest } = body;
  for (const key of Object.keys(rest).slice(0, 20)) errors.add(key.slice(0, 40), "is not a field of this request");
  const some = Array.isArray(ids) && ids.length <= SHOWN && ids.every((id) => typeof id === "string");
  if (!(all === true && ids === undefined) && !(some && all === undefined)) errors.add("ids", "give a list of ids, or all: true");
  errors.throwIfAny();

  await db.notification.updateMany({ where: { userId: actor.id, readAt: null, ...(all === true ? {} : { id: { in: ids as string[] } }) }, data: { readAt: new Date() } });
}
