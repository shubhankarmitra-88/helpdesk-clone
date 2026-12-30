import type { Prisma, PrismaClient, Ticket } from "@/generated/prisma/client";
import { notify } from "@/features/notifications/server/notify";
import type { PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";
import { planTransition, type TransitionEvent } from "@/features/tickets/server/workflow/transitions";

export type ApplyOptions = {
  /** The version the caller last saw. A different current version means someone changed the ticket: VERSION_CONFLICT. */
  expectedVersion?: number;
  /** How the person acted, when not signed in to the app. Written on each history line. */
  via?: "email_link";
  /** For tests. */
  now?: Date;
};

const conflict = () => new AppError("VERSION_CONFLICT", "The request was changed by someone else. Reload it and try again.");

/**
 * Runs one event on a ticket (by its public code). This is the only function that changes a ticket's status.
 *
 * 1. Load the ticket, plan the change (src/features/tickets/server/workflow/transitions.ts). Any rule failure throws here: nothing is written.
 * 2. In ONE transaction: update the ticket only if its version is still the one that was read (compare and swap),
 *    then write the history. If either step fails, both are undone.
 * Two people acting at the same moment: one wins, the other gets VERSION_CONFLICT (or INVALID_STATE when they read
 * after the winner finished).
 */
export async function applyTransition(db: PrismaClient, code: string, event: TransitionEvent, actor: PolicyUser, options: ApplyOptions = {}): Promise<Ticket> {
  const now = options.now ?? new Date();

  const ticket = await db.ticket.findUnique({ where: { code } });
  if (!ticket) throw new AppError("NOT_FOUND", "Ticket not found");

  let assignee: PolicyUser | null = null;
  if (event.type === "reassign") {
    const row = await db.user.findUnique({ where: { id: String(event.assigneeId) } });
    if (row) assignee = { id: row.id, roles: row.roles, groupId: row.groupId, active: row.active };
  }

  const plan = planTransition(ticket, event, actor, { now, assignee });
  if (options.expectedVersion !== undefined && options.expectedVersion !== ticket.version) throw conflict();

  // Nothing to change and nothing to record: the version stays, so other open pages stay valid.
  if (plan.audit.length === 0 && Object.keys(plan.patch).length === 0) return ticket;

  return db.$transaction(async (tx) => {
    const changed = await tx.ticket.updateMany({
      where: { id: ticket.id, version: ticket.version },
      data: { ...plan.patch, version: { increment: 1 } },
    });
    if (changed.count !== 1) throw conflict();

    // One change can write several lines. They are written one by one, so the database numbers them (seq) in order.
    // The history is ordered by seq, never by time: two servers can disagree about the time.
    for (const line of plan.audit) {
      await tx.auditEvent.create({
        data: {
          ticketId: ticket.id,
          actorId: actor.id,
          type: line.type,
          fromStatus: line.fromStatus,
          toStatus: line.toStatus,
          diff: (options.via ? { ...line.diff, via: options.via } : line.diff) as Prisma.InputJsonValue | undefined,
          createdAt: now,
        },
      });
    }

    await notify(tx, ticket.id, { kind: event.type, actorId: actor.id, from: ticket.status }, now);

    return tx.ticket.findUniqueOrThrow({ where: { id: ticket.id } });
  });
}
