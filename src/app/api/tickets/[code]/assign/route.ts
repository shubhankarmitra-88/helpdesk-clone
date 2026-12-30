import { handleAuthed } from "@/server/auth/route";
import { readOptionalJsonObject } from "@/server/body";
import { getDb } from "@/server/db";
import { json } from "@/server/http";
import { assignTicket } from "@/server/queue/actions";

/** Pick up (empty body) or, for a lead, give to a person ({ assigneeId }). */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/assign">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readOptionalJsonObject(request);
  return json({ ticket: await assignTicket(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
