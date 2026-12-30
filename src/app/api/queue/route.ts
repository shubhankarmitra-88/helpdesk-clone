import { handleAuthed } from "@/server/auth/route";
import { getDb } from "@/server/db";
import { json } from "@/server/http";
import { listQueue } from "@/server/queue/service";
import { parseInboxQuery } from "@/server/tickets/query";

/** The open requests of my group, oldest first. Query: category, priority, limit, cursor. */
export const GET = handleAuthed(
  async ({ request, user }) => json(await listQueue(getDb(), user, parseInboxQuery(new URL(request.url).searchParams)), { headers: { "cache-control": "no-store" } }),
  { can: "queue:view" },
);
