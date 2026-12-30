import type { PrismaClient, Role } from "@/generated/prisma/client";

export type CurrentUser = { id: string; email: string; name: string; roles: Role[]; groupId: string | null };

/** Loads an active user by id. Returns null for a missing or deactivated user. */
export async function loadActiveUser(db: PrismaClient, id: string | undefined): Promise<CurrentUser | null> {
  if (!id) return null;
  const user = await db.user.findFirst({ where: { id, active: true } });
  return user ? { id: user.id, email: user.email, name: user.name, roles: user.roles, groupId: user.groupId } : null;
}
