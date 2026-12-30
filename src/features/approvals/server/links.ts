import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@/generated/prisma/client";
import { fieldsOf, labelled } from "@/features/tickets/server/detail";
import type { TicketDto } from "@/features/tickets/server/dto";
import { applyTransition } from "@/features/tickets/server/workflow/apply";
import { can, type PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";

/**
 * "Approve" from an email, WITHOUT signing in: whoever holds the link acts as the approver. That is why the link
 * - approves only (rejecting and asking for changes need sign-in),
 * - works once, for 72 hours, for one request and one approver,
 * - dies when the request leaves "waiting for approval", also if it comes back later,
 * - changes nothing when it is opened (mail scanners open links): only the button does.
 */
const HOURS = 72;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
const gone = () => new AppError("GONE", "This link no longer works.");

/** A new token. Only its hash is stored, so reading the database gives nobody a working link. */
export async function createApprovalLink(db: PrismaClient, link: { ticketId: string; approverId: string }, now: Date): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.approvalLink.create({ data: { ...link, tokenHash: hashOf(token), createdAt: now, expiresAt: new Date(now.getTime() + HOURS * 3_600_000) } });
  return token;
}

/** The link with its ticket and approver, when it still works now. */
async function usable(db: PrismaClient, token: string, now: Date) {
  if (!TOKEN.test(token)) return null;
  const link = await db.approvalLink.findUnique({
    where: { tokenHash: hashOf(token) },
    include: {
      approver: { select: { id: true, name: true, roles: true, groupId: true, active: true } },
      ticket: { include: { requester: { select: { name: true } }, category: { select: { name: true, fieldSchema: true } } } },
    },
  });
  if (!link || link.usedAt || link.expiresAt <= now) return null;
  const { approver, ticket } = link;
  const actor: PolicyUser = approver;
  // The current rules, not the ones of the day the email was sent: still this request's approver, still waiting.
  if (!can(actor, "ticket:approve", { ...ticket, routed: ticket.routedAt !== null })) return null;
  // Sent before the request was last sent back: that was a different request.
  if (link.createdAt < ticket.stepEnteredAt) return null;
  return { id: link.id, ticket, approver, actor };
}

export type ApprovalView = {
  code: string;
  title: string;
  requester: string;
  approver: string;
  category: string;
  priority: TicketDto["priority"];
  description: string;
  fields: { label: string; value: string }[];
  /** Sent back with the approval: what was approved is what was on the screen. */
  version: number;
};

/** What the page behind the link shows. Changes nothing. Null when the link does not work. */
export async function readApprovalLink(db: PrismaClient, token: string, now = new Date()): Promise<ApprovalView | null> {
  const link = await usable(db, token, now);
  if (!link) return null;
  const { ticket, approver } = link;
  return {
    code: ticket.code,
    title: ticket.title,
    requester: ticket.requester.name,
    approver: approver.name,
    category: ticket.category.name,
    priority: ticket.priority as TicketDto["priority"],
    description: ticket.description,
    fields: labelled(fieldsOf(ticket.category.fieldSchema) ?? [], (ticket.extra ?? {}) as Record<string, string>),
    version: ticket.version,
  };
}

export async function approveByLink(db: PrismaClient, token: string, options: { expectedVersion?: number } = {}, now = new Date()): Promise<{ code: string }> {
  const link = await usable(db, token, now);
  if (!link) throw gone();
  // Use it first: of two clicks at the same moment only one gets this far.
  const claimed = await db.approvalLink.updateMany({ where: { id: link.id, usedAt: null }, data: { usedAt: now } });
  if (claimed.count !== 1) throw gone();
  try {
    await applyTransition(db, link.ticket.code, { type: "approve" }, link.actor, { expectedVersion: options.expectedVersion, now, via: "email_link" });
  } catch (error) {
    // Nothing was approved (for example the request changed): the link stays usable.
    await db.approvalLink.update({ where: { id: link.id }, data: { usedAt: null } });
    throw error;
  }
  return { code: link.ticket.code };
}
