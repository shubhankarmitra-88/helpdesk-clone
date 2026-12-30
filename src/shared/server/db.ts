import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getEnv } from "@/shared/server/env";

export function createDb(connectionString: string | undefined, pool: { max?: number } = {}): PrismaClient {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
  }
  // Prisma's default is to give up after 2 s without a free connection, and the user gets an error.
  // A short wait is better: the database may be busy, or the machine slow.
  return new PrismaClient({ adapter: new PrismaPg({ connectionString, ...pool }), transactionOptions: { maxWait: 10_000, timeout: 10_000 } });
}

// One client for each copy of the generated PrismaClient class, kept on globalThis. There can be more than one copy:
// - a built app bundles pages and API routes apart, so each has its own class, and they run side by side;
// - in development, `prisma generate` and hot reload make a NEW class. A client of the old class would not know the
//   new tables ("Cannot read properties of undefined (reading 'findMany')").
// A client is never disconnected here: another copy may be using it right now. Idle connections close by themselves.
const globalForDb = globalThis as unknown as { __helpdeskDbs?: WeakMap<typeof PrismaClient, PrismaClient> };

/** Lazy: the client is created on first use, so importing this file never needs a database. */
export function getDb(): PrismaClient {
  const clients = (globalForDb.__helpdeskDbs ??= new WeakMap());
  let client = clients.get(PrismaClient);
  if (!client) {
    client = createDb(getEnv().DATABASE_URL);
    clients.set(PrismaClient, client);
  }
  return client;
}
