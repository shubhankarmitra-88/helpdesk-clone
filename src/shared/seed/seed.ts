import type { PrismaClient } from "@/generated/prisma/client";
import { DEMO_GROUPS, DEMO_USERS } from "@/shared/seed/demo-data";

/**
 * Demo accounts would be a backdoor in production (the dev-only demo login signs in as them).
 * Refuse unless the caller says so out loud.
 */
export function assertSafeToSeed(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === "production" && env.ALLOW_DEMO_SEED !== "yes") {
    throw new Error(
      "Refusing to seed demo data with NODE_ENV=production. Set ALLOW_DEMO_SEED=yes only for a throw-away environment.",
    );
  }
}

export type SeedSummary = { groups: number; users: number };

/**
 * Creates or updates the demo groups and users. Safe to run many times.
 * It never deletes anything. Running it again resets these demo records to the values in demo-data.ts.
 */
export async function seedDemoData(db: PrismaClient): Promise<SeedSummary> {
  await db.$transaction(async (tx) => {
    // 1. Groups (no lead yet, because leads are users)
    for (const g of DEMO_GROUPS) {
      await tx.group.upsert({ where: { name: g.name }, create: { name: g.name }, update: {} });
    }
    const groups = new Map((await tx.group.findMany({ where: { name: { in: DEMO_GROUPS.map((g) => g.name) } } })).map((g) => [g.name, g.id]));

    // 2. Users with roles and group (no manager yet, because managers are users)
    for (const u of DEMO_USERS) {
      const groupId = u.group ? groups.get(u.group) : undefined;
      if (u.group && !groupId) throw new Error(`Unknown demo group: ${u.group}`);
      const data = { name: u.name, roles: u.roles, active: true, groupId: groupId ?? null };
      await tx.user.upsert({ where: { email: u.email }, create: { email: u.email, ...data }, update: data });
    }
    const users = new Map((await tx.user.findMany({ where: { email: { in: DEMO_USERS.map((u) => u.email) } } })).map((u) => [u.email, u.id]));

    // 3. Managers
    for (const u of DEMO_USERS) {
      const managerId = u.manager ? users.get(u.manager) : null;
      if (u.manager && !managerId) throw new Error(`Unknown demo manager: ${u.manager}`);
      await tx.user.update({ where: { email: u.email }, data: { managerId: managerId ?? null } });
    }

    // 4. Group leads
    for (const g of DEMO_GROUPS) {
      const leadId = users.get(g.lead);
      if (!leadId) throw new Error(`Unknown demo lead: ${g.lead}`);
      await tx.group.update({ where: { name: g.name }, data: { leadId } });
    }
  });

  return { groups: DEMO_GROUPS.length, users: DEMO_USERS.length };
}
