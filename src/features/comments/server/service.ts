import type { PrismaClient } from "@/generated/prisma/client";
import { notify } from "@/features/notifications/server/notify";
import { assertCan, can, type PolicyTicket, type PolicyUser } from "@/shared/auth/policy";
import { countCharacters, hasForbiddenControlCharacters } from "@/features/catalog/server/validate";
import { AppError, FieldErrorCollector } from "@/shared/server/errors";

export const COMMENT_MAX = 5000;
/** The author may change or delete a comment for this long. */
export const CHANGE_WINDOW_MS = 5 * 60 * 1000;

export type Visibility = "PUBLIC" | "INTERNAL";

export type CommentDto = {
  id: string;
  author: { name: string };
  body: string;
  visibility: Visibility;
  createdAt: string;
  edited: boolean;
  /** The viewer may edit or delete it now. */
  canChange: boolean;
};

type Options = { now?: Date };

const CODE = /^TN-\d{6,}$/;
const WITH_AUTHOR = { author: { select: { name: true } } } as const;
const notFound = () => new AppError("NOT_FOUND", "Ticket not found");

type Row = { id: string; body: string; visibility: Visibility; createdAt: Date; editedAt: Date | null; authorId: string; author: { name: string } };

/** The ticket, only for a person who may see it. Every function here starts with this. */
async function visibleTicket(db: PrismaClient, actor: PolicyUser, code: string) {
  if (!CODE.test(code)) throw notFound();
  const row = await db.ticket.findUnique({ where: { code }, select: { id: true, requesterId: true, approverId: true, groupId: true, status: true, routedAt: true } });
  if (!row) throw notFound();
  const ticket: PolicyTicket = { requesterId: row.requesterId, approverId: row.approverId, groupId: row.groupId, status: row.status, routed: row.routedAt !== null };
  assertCan(actor, "ticket:view", ticket);
  return { id: row.id, ticket };
}

const mayWrite = (actor: PolicyUser, ticket: PolicyTicket, visibility: Visibility) =>
  can(actor, visibility === "INTERNAL" ? "comment:create_internal" : "comment:create_public", ticket);

const changeable = (actor: PolicyUser, ticket: PolicyTicket, row: Row, now: Date) =>
  row.authorId === actor.id && now.getTime() - row.createdAt.getTime() <= CHANGE_WINDOW_MS && mayWrite(actor, ticket, row.visibility);

const toDto = (actor: PolicyUser, ticket: PolicyTicket, row: Row, now: Date): CommentDto => ({
  id: row.id,
  author: { name: row.author.name },
  body: row.body,
  visibility: row.visibility,
  createdAt: row.createdAt.toISOString(),
  edited: row.editedAt !== null,
  canChange: changeable(actor, ticket, row, now),
});

/** Oldest first. Internal notes are left out in the QUERY for people who may not read them, so they never leave the database. */
export async function listComments(db: PrismaClient, actor: PolicyUser, code: string, options: Options = {}): Promise<CommentDto[]> {
  const { id, ticket } = await visibleTicket(db, actor, code);
  const now = options.now ?? new Date();
  const rows = await db.comment.findMany({
    where: { ticketId: id, deletedAt: null, ...(can(actor, "comment:view_internal", ticket) ? {} : { visibility: "PUBLIC" }) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: WITH_AUTHOR,
  });
  return rows.map((row) => toDto(actor, ticket, row, now));
}

/** The text of a comment: trimmed, 1 to 5000 characters, line breaks allowed. */
function readText(raw: unknown, errors: FieldErrorCollector): string {
  if (typeof raw !== "string" || raw.trim() === "") errors.add("body", raw === undefined || typeof raw === "string" ? "is required" : "must be text");
  else {
    const value = raw.trim();
    if (hasForbiddenControlCharacters(value)) errors.add("body", "contains characters that are not allowed");
    else if (value.length > COMMENT_MAX * 2 || countCharacters(value) > COMMENT_MAX) errors.add("body", `must be at most ${COMMENT_MAX} characters`);
    else return value;
  }
  return "";
}

function rejectUnknown(body: Record<string, unknown>, allowed: string[], errors: FieldErrorCollector) {
  for (const key of Object.keys(body).filter((k) => !allowed.includes(k)).slice(0, 20)) errors.add(key.slice(0, 40), "is not a field of this request");
}

/** Body: { body, visibility: "PUBLIC" | "INTERNAL" }. The visibility must be said: there is no default to get wrong. */
export async function addComment(db: PrismaClient, actor: PolicyUser, code: string, input: Record<string, unknown>, options: Options = {}): Promise<CommentDto> {
  const { id, ticket } = await visibleTicket(db, actor, code);
  const now = options.now ?? new Date();

  const errors = new FieldErrorCollector();
  rejectUnknown(input, ["body", "visibility"], errors);
  const text = readText(input.body, errors);
  const { visibility } = input;
  if (visibility !== "PUBLIC" && visibility !== "INTERNAL") errors.add("visibility", "must be one of: PUBLIC, INTERNAL");
  errors.throwIfAny();

  if (!mayWrite(actor, ticket, visibility as Visibility)) throw new AppError("FORBIDDEN", "You are not allowed to do that.");
  const row = await db.$transaction(async (tx) => {
    const made = await tx.comment.create({ data: { ticketId: id, authorId: actor.id, body: text, visibility: visibility as Visibility, createdAt: now }, include: WITH_AUTHOR });
    await notify(tx, id, { kind: visibility === "INTERNAL" ? "comment_internal" : "comment_public", actorId: actor.id, from: ticket.status }, now);
    return made;
  });
  return toDto(actor, ticket, row, now);
}

/** The comment the actor wants to change. One they may not read does not exist for them. */
async function ownComment(db: PrismaClient, actor: PolicyUser, code: string, commentId: string, now: Date) {
  const { id, ticket } = await visibleTicket(db, actor, code);
  const row = await db.comment.findFirst({ where: { id: commentId, ticketId: id, deletedAt: null }, include: WITH_AUTHOR });
  if (!row || (row.visibility === "INTERNAL" && !can(actor, "comment:view_internal", ticket))) throw new AppError("NOT_FOUND", "Comment not found");
  if (row.authorId !== actor.id || !mayWrite(actor, ticket, row.visibility)) throw new AppError("FORBIDDEN", "You can change only your own comments.");
  if (!changeable(actor, ticket, row, now)) throw new AppError("INVALID_STATE", "A comment can be changed for 5 minutes only.");
  return { row, ticket };
}

/** Body: { body } */
export async function editComment(db: PrismaClient, actor: PolicyUser, code: string, commentId: string, input: Record<string, unknown>, options: Options = {}): Promise<CommentDto> {
  const now = options.now ?? new Date();
  const { row, ticket } = await ownComment(db, actor, code, commentId, now);
  const errors = new FieldErrorCollector();
  rejectUnknown(input, ["body"], errors);
  const text = readText(input.body, errors);
  errors.throwIfAny();
  const saved = await db.comment.update({ where: { id: row.id }, data: { body: text, editedAt: now }, include: WITH_AUTHOR });
  return toDto(actor, ticket, saved, now);
}

/** The comment leaves every page, but the row stays. */
export async function deleteComment(db: PrismaClient, actor: PolicyUser, code: string, commentId: string, options: Options = {}): Promise<void> {
  const now = options.now ?? new Date();
  const { row } = await ownComment(db, actor, code, commentId, now);
  await db.comment.update({ where: { id: row.id }, data: { deletedAt: now } });
}
