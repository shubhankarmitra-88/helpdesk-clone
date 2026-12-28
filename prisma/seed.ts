// Run with: npm run db:seed   (needs the database from `npm run db:up` and migrations applied)
import { createDb } from "@/server/db";
import { assertSafeToSeed, seedDemoData } from "@/server/seed/seed";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // file missing: fine
  }
}

async function main() {
  assertSafeToSeed(process.env);
  const db = createDb(process.env.DATABASE_URL);
  try {
    const summary = await seedDemoData(db);
    console.log(`Seeded ${summary.groups} groups and ${summary.users} demo users (all @helpdesk.test).`);
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
