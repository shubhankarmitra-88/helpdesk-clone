import type { PrismaClient } from "@/generated/prisma/client";
import { createApprovalLink } from "@/features/approvals/server/links";
import { NOTIFICATION_TEXT } from "@/features/notifications/lib/text";
import { can } from "@/shared/auth/policy";
import { getLogger } from "@/shared/server/log";
import { MailError, type Mailer } from "@/shared/server/mail";

/** Minutes to wait after each failed try. The try after the last wait is the final one. */
const RETRY_MINUTES = [1, 5, 30, 30];
/** An email older than this is old news (for example the worker was off): it is not sent. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Addresses that can never receive mail (RFC 2606). The demo users have them; sending would only bounce.
const RESERVED = /\.(test|example|invalid|localhost)$/i;

export type Result = { sent: number; failed: number; skipped: number };

/**
 * Sends the emails that are due. Safe to run in several processes: each row is claimed before it is sent.
 * If the process dies between sending and saving, that one email is sent again later.
 */
export async function sendDueEmails(db: PrismaClient, mailer: Mailer, options: { now?: Date; appUrl: string }): Promise<Result> {
  const now = options.now ?? new Date();
  const result: Result = { sent: 0, failed: 0, skipped: 0 };
  const due = await db.notification.findMany({
    where: { emailDueAt: { lte: now } },
    orderBy: { emailDueAt: "asc" },
    take: 20,
    include: {
      user: { select: { id: true, email: true, name: true, active: true, roles: true, groupId: true } },
      ticket: { select: { id: true, code: true, title: true, requesterId: true, approverId: true, groupId: true, status: true, routedAt: true } },
    },
  });

  for (const row of due) {
    const wait = RETRY_MINUTES[row.emailAttempts];
    // Claim: the next try is written first, and only one process can change the value it read.
    const claimed = await db.notification.updateMany({
      where: { id: row.id, emailDueAt: row.emailDueAt },
      data: { emailDueAt: new Date(now.getTime() + (wait ?? 30) * 60_000), emailAttempts: { increment: 1 } },
    });
    if (claimed.count !== 1) continue;
    const finish = (data: { emailSentAt?: Date; emailError: string | null }) => db.notification.update({ where: { id: row.id }, data: { ...data, emailDueAt: null } });

    // Permissions can have changed since the notification was written.
    const { user, ticket } = row;
    const reason =
      now.getTime() - row.createdAt.getTime() > MAX_AGE_MS ? "too old"
      : RESERVED.test(user.email) ? "reserved address"
      : !can(user, "ticket:view", { ...ticket, routed: ticket.routedAt !== null }) ? "not allowed"
      : null;
    if (reason) {
      await finish({ emailError: `Not sent: ${reason}` });
      result.skipped++;
      continue;
    }

    const what = NOTIFICATION_TEXT[row.type];
    try {
      const open = new URL(`/tickets/${ticket.code}`, options.appUrl);
      // Only the person who can approve now gets a link that works without sign-in.
      const mayApprove = row.type === "APPROVAL_NEEDED" && can(user, "ticket:approve", { ...ticket, routed: ticket.routedAt !== null });
      const links = mayApprove
        ? `Approve (no sign-in, works once, 72 hours):\n${new URL(`/a/${await createApprovalLink(db, { ticketId: ticket.id, approverId: user.id }, now)}`, options.appUrl)}\nOpen it, to reject or to ask for changes: ${open}`
        : `Open it: ${open}`;
      await mailer.send({
        to: { address: user.email, name: user.name },
        subject: `${ticket.code} ${what}`,
        // The number, the title and links. Never the description or a comment.
        text: `${ticket.code}: ${ticket.title}\nThis request ${what}.\n\n${links}\n`,
      });
      await finish({ emailSentAt: now, emailError: null });
      result.sent++;
    } catch (error) {
      const message = error instanceof MailError ? error.message : "Sending failed";
      const givingUp = wait === undefined || (error instanceof MailError && error.permanent);
      if (givingUp) await finish({ emailError: message });
      else await db.notification.update({ where: { id: row.id }, data: { emailError: message } });
      // No address and no text in the log.
      getLogger()[givingUp ? "error" : "warn"]({ notificationId: row.id, attempt: row.emailAttempts + 1 }, givingUp ? "email given up" : "email failed, will retry");
      result.failed++;
    }
  }
  return result;
}
