import type { PrismaClient, User } from "@/generated/prisma/client";

export type LoginResult = { status: "ok"; user: User; created: boolean } | { status: "inactive" };

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "P2002";
}

/**
 * Finds the user for a verified email, or creates one with the REQUESTER role on first sign-in.
 * - Email is stored lowercase. Lookup ignores case, so older mixed-case rows still match.
 * - A deactivated user is refused (the account may have been switched off by an admin).
 * - Two first sign-ins at the same moment create one row, not two.
 */
export async function findOrCreateUserForLogin(db: PrismaClient, input: { email: string; name: string }): Promise<LoginResult> {
  const email = input.email.trim().toLowerCase();

  const find = () => db.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } } });

  let user = await find();
  let created = false;
  if (!user) {
    try {
      user = await db.user.create({ data: { email, name: input.name, roles: ["REQUESTER"] } });
      created = true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      user = await find(); // someone else created it first
    }
  }
  if (!user) throw new Error("User lookup failed after create");
  if (!user.active) return { status: "inactive" };
  return { status: "ok", user, created };
}
