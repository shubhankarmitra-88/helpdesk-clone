import { listCatalog } from "@/server/catalog/service";
import { handleAuthed } from "@/server/auth/route";
import { getDb } from "@/server/db";
import { json } from "@/server/http";

/**
 * The request types for the "new request" form: categories, sub-categories, extra fields, approval flag.
 * Anyone who may raise a request may read it. It changes rarely, so browsers may keep it for a minute.
 */
export const GET = handleAuthed(
  async () => json({ categories: await listCatalog(getDb()) }, { headers: { "cache-control": "private, max-age=60" } }),
  { can: "ticket:create" },
);
