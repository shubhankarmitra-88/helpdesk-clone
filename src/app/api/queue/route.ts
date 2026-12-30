import { handleAuthed } from "@/shared/auth/route";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { listQueue } from "@/features/queue/server/service";
import { parseInboxQuery } from "@/features/tickets/server/query";

/** The open requests of my group, oldest first. Query: category, priority, limit, cursor. */
export const GET = handleAuthed(
  async ({ request, user }) => json(await listQueue(getDb(), user, parseInboxQuery(new URL(request.url).searchParams)), { headers: { "cache-control": "no-store" } }),
  { can: "queue:view" },
);
