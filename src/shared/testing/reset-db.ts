import type { PrismaClient } from "@/generated/prisma/client";

/**
 * Empties the tables, children first. For integration tests on the TEST database only.
 * AuditEvent rows are immutable (a trigger rejects UPDATE and DELETE), so they are emptied with TRUNCATE.
 * The ticket code sequence restarts, so the first ticket of a test is TN-000001.
 */
export async function resetDb(db: PrismaClient): Promise<void> {
  await db.$executeRawUnsafe('TRUNCATE TABLE "ApprovalLink", "Notification", "Attachment", "Comment", "AuditEvent", "Ticket"');
  await db.$executeRawUnsafe("ALTER SEQUENCE ticket_code_seq RESTART WITH 1");
  await db.subCategory.deleteMany();
  await db.category.deleteMany();
  await db.user.deleteMany();
  await db.group.deleteMany();
}
