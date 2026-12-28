import { defineConfig } from "prisma/config";

// Prisma 7 does not read .env files itself. Load .env.local / .env if present.
for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(file);
  } catch {
    // file missing: fine
  }
}

// `prisma generate` never connects, so it works without DATABASE_URL (CI install).
// Every other command needs the real URL and fails if it is missing.
const url = process.env.DATABASE_URL ?? (process.argv.includes("generate") ? "postgresql://unused:unused@localhost:5432/unused" : "");
if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations", seed: "tsx prisma/seed.ts" },
  datasource: { url },
});
