import type { PrismaClient } from "@/generated/prisma/client";
import { checkFile, MAX_FILES_PER_TICKET } from "@/features/attachments/server/rules";
import { assertCan, can, type PolicyTicket, type PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";
import { getLogger } from "@/shared/server/log";
import { newStorageKey, type Storage } from "@/shared/server/storage";

export type AttachmentDto = {
  id: string;
  name: string;
  size: number;
  addedBy: { name: string };
  createdAt: string;
  /** The viewer may remove it now. */
  canRemove: boolean;
};

const CODE = /^TN-\d{6,}$/;
const WITH_UPLOADER = { uploader: { select: { name: true } } } as const;
const ticketNotFound = () => new AppError("NOT_FOUND", "Ticket not found");
const fileNotFound = () => new AppError("NOT_FOUND", "File not found");
const tooMany = () => new AppError("INVALID_STATE", `A request can have ${MAX_FILES_PER_TICKET} files at most.`);

type Row = { id: string; name: string; size: number; createdAt: Date; uploaderId: string; uploader: { name: string } };

/** The ticket, only for a person who may see it. Every function here starts with this. */
async function visibleTicket(db: PrismaClient, actor: PolicyUser, code: string) {
  if (!CODE.test(code)) throw ticketNotFound();
  const row = await db.ticket.findUnique({ where: { code }, select: { id: true, requesterId: true, approverId: true, groupId: true, status: true, routedAt: true } });
  if (!row) throw ticketNotFound();
  const ticket: PolicyTicket = { requesterId: row.requesterId, approverId: row.approverId, groupId: row.groupId, status: row.status, routed: row.routedAt !== null };
  assertCan(actor, "ticket:view", ticket);
  return { id: row.id, ticket };
}

const toDto = (actor: PolicyUser, ticket: PolicyTicket, row: Row): AttachmentDto => ({
  id: row.id,
  name: row.name,
  size: row.size,
  addedBy: { name: row.uploader.name },
  createdAt: row.createdAt.toISOString(),
  canRemove: row.uploaderId === actor.id && can(actor, "attachment:add", ticket),
});

export async function listAttachments(db: PrismaClient, actor: PolicyUser, code: string): Promise<AttachmentDto[]> {
  const { id, ticket } = await visibleTicket(db, actor, code);
  const rows = await db.attachment.findMany({ where: { ticketId: id, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], include: WITH_UPLOADER });
  return rows.map((row) => toDto(actor, ticket, row));
}

export async function addAttachment(db: PrismaClient, storage: Storage, actor: PolicyUser, code: string, file: { name: string; bytes: Uint8Array }): Promise<AttachmentDto> {
  const { id, ticket } = await visibleTicket(db, actor, code);
  assertCan(actor, "attachment:add", ticket);
  const { name, mime } = checkFile(file.name, file.bytes);
  const live = { ticketId: id, deletedAt: null };
  if ((await db.attachment.count({ where: live })) >= MAX_FILES_PER_TICKET) throw tooMany();

  const storageKey = newStorageKey();
  await storage.put(storageKey, file.bytes);
  try {
    const row = await db.$transaction(async (tx) => {
      // One upload at a time per ticket, so two uploads cannot both take the last place.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${id}))`;
      if ((await tx.attachment.count({ where: live })) >= MAX_FILES_PER_TICKET) throw tooMany();
      return tx.attachment.create({ data: { ticketId: id, uploaderId: actor.id, name, mime, size: file.bytes.length, storageKey }, include: WITH_UPLOADER });
    });
    return toDto(actor, ticket, row);
  } catch (error) {
    await storage.remove(storageKey).catch(() => getLogger().warn({ storageKey }, "a file without a record was left in storage"));
    throw error;
  }
}

/** A file that is on this ticket and not removed. */
async function liveFile(db: PrismaClient, ticketId: string, attachmentId: string) {
  const row = await db.attachment.findFirst({ where: { id: attachmentId, ticketId, deletedAt: null } });
  if (!row) throw fileNotFound();
  return row;
}

export async function readAttachment(db: PrismaClient, storage: Storage, actor: PolicyUser, code: string, attachmentId: string) {
  const { id } = await visibleTicket(db, actor, code);
  const row = await liveFile(db, id, attachmentId);
  return { name: row.name, mime: row.mime, bytes: await storage.get(row.storageKey) };
}

/** The file leaves every page. The row and the bytes stay. */
export async function removeAttachment(db: PrismaClient, actor: PolicyUser, code: string, attachmentId: string): Promise<void> {
  const { id, ticket } = await visibleTicket(db, actor, code);
  const row = await liveFile(db, id, attachmentId);
  assertCan(actor, "attachment:add", ticket);
  if (row.uploaderId !== actor.id) throw new AppError("FORBIDDEN", "You can remove only your own files.");
  await db.attachment.update({ where: { id: row.id }, data: { deletedAt: new Date() } });
}
