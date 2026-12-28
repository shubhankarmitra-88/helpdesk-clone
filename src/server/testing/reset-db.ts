import type { PrismaClient } from "@/generated/prisma/client";

/** Empties the tables, children first. For integration tests on the TEST database only. */
export async function resetDb(db: PrismaClient): Promise<void> {
  await db.subCategory.deleteMany();
  await db.category.deleteMany();
  await db.user.deleteMany();
  await db.group.deleteMany();
}
