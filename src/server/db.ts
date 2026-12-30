import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/server/env";

export function createDb(connectionString: string | undefined, pool: { max?: number } = {}): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  }
  // Prisma's default is to give up after 2 s without a free connection, and the user gets an error.
  // A short wait is better: the database may be busy, or the machine slow.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, ...pool }), transactionOptions: { maxWait: 10_000, timeout: 10_000 } });
}

// One client per process. In development, hot reload re-runs this file but keeps globalThis, so the client lives there.
// After `prisma generate` the generated client is a NEW class. A client built from the old class would not know the
// new tables (the cause of "Cannot read properties of undefined (reading 'findMany')" in a running dev server),
// so the cache remembers which class built the client.
type CachedDb = { client: PrismaClient; builtFrom: unknown };
const globalForDb = globalThis as unknown as { __helpdeskDb?: CachedDb };

/** Lazy: the client is created on first use, so importing this file never needs a database. */
export function getDb(): PrismaClient {
  const cached = globalForDb.__helpdeskDb;
  if (cached && cached.builtFrom === PrismaClient) return cached.client;

  if (cached) void cached.client.$disconnect().catch(() => {}); // a newer generated client was loaded: retire the old one
  const client = createDb(getEnv().DATABASE_URL);
  globalForDb.__helpdeskDb = { client, builtFrom: PrismaClient };
  return client;
}
