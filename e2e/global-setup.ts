import { execFileSync } from "node:child_process";
import pg from "pg";
import { testDatabaseUrl } from "./env";

/** Fresh demo people and catalog, and no tickets. */
export default async function globalSetup() {
  const url = testDatabaseUrl();
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    await db.query('TRUNCATE TABLE "Ticket" CASCADE');
    await db.query("ALTER SEQUENCE ticket_code_seq RESTART WITH 1");
  } finally {
    await db.end();
  }
  execFileSync("npm", ["run", "-s", "db:seed"], { env: { ...process.env, DATABASE_URL: url, NODE_ENV: "development" }, stdio: "inherit" });
}
