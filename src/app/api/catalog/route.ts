import { listCatalog } from "@/features/catalog/server/service";
import { handleAuthed } from "@/shared/auth/route";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";

/**
 * The request types for the "new request" form: categories, sub-categories, extra fields, approval flag.
 * Anyone who may raise a request may read it. It changes rarely, so browsers may keep it for a minute.
 */
export const GET = handleAuthed(
  async () => json({ categories: await listCatalog(getDb()) }, { headers: { "cache-control": "private, max-age=60" } }),
  { can: "ticket:create" },
);
