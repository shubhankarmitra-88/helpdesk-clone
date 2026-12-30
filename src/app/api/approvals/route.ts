import { handleAuthed } from "@/shared/auth/route";
import { listApprovals } from "@/features/approvals/server/service";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { parseInboxQuery } from "@/features/tickets/server/query";

/**
 * The approver's inbox: requests that wait for my approval, the one waiting longest first.
 * Query: category, priority, limit (1-50, default 20), cursor. There is no status filter.
 */
export const GET = handleAuthed(
  async ({ request, user }) => {
    const query = parseInboxQuery(new URL(request.url).searchParams);
    return json(await listApprovals(getDb(), user, query), { headers: { "cache-control": "no-store" } });
  },
  { can: "approvals:view" },
);
