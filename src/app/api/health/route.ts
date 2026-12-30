import { getDb } from "@/shared/server/db";
import { handle, json } from "@/shared/server/http";
import { getLogger } from "@/shared/server/log";

/**
 * Readiness check for deploys: 200 when the app can reach its database, 503 otherwise.
 * It reads the request (through handle), so Next runs it per request instead of baking it in at build time.
 */
export const GET = handle(async (_request, _context, requestId) => {
  try {
    await getDb().$queryRaw`select 1`;
  } catch (err) {
    // The client only sees "down". The reason goes to the log, tied to the request ID.
    getLogger().child({ requestId }).warn({ err }, "health check: database unreachable");
    return json({ status: "unavailable", db: "down" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
  return json({ status: "ok", db: "up" }, { headers: { "cache-control": "no-store" } });
});
