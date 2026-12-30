// Run with: npm run db:seed:catalog   (add --overwrite to reset existing rows to the defaults)
// Safe for production: it creates no users and, by default, only adds what is missing.
import { seedCatalog } from "@/features/catalog/server/seed";
import { createDb } from "@/shared/server/db";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // file missing: fine
  }
}

async function main() {
  const overwrite = process.argv.includes("--overwrite");
  const db = createDb(process.env.DATABASE_URL);
  try {
    const s = await seedCatalog(db, { overwrite });
    console.log(
      `Catalog: ${s.categories} categories, ${s.subCategories} sub-categories (${s.createdCategories} and ${s.createdSubCategories} created${overwrite ? ", existing rows reset" : ", existing rows kept"}).`,
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
