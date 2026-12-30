export const PORT = Number(process.env.E2E_PORT ?? 3998);
export const BASE_URL = `http://localhost:${PORT}`;
export const SERVER_LOG = "e2e-server.log";

/** The end-to-end tests EMPTY the tickets, so they refuse any database that is not clearly a test database. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith("_test")) throw new Error('TEST_DATABASE_URL must name a database that ends with "_test".');
  return url;
}
