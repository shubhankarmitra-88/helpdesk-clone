import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/server/env";

export function createDb(connectionString: string | undefined): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

// One client per process. In dev, hot reload re-runs this file, so keep it on globalThis.
const globalForDb = globalThis as unknown as { __db?: PrismaClient };

/** Lazy: the client is created on first use, so importing this file never needs a database. */
export function getDb(): PrismaClient {
  globalForDb.__db ??= createDb(getEnv().DATABASE_URL);
  return globalForDb.__db;
}
