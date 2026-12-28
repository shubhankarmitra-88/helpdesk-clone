import { handleAuthed } from "@/server/auth/route";
import { getDb } from "@/server/db";
import { json } from "@/server/http";
import { getTicket } from "@/server/tickets/service";

/**
 * One ticket, by its code (TN-000001). Anyone who may see it: the requester, the approver, the group's staff after
 * routing, an admin. The permission policy decides inside the service. Anyone else gets 404, as if it did not exist.
 */
export const GET = handleAuthed<RouteContext<"/api/tickets/[code]">>(async ({ user, context }) => {
  const { code } = await context.params;
  return json({ ticket: await getTicket(getDb(), user, code) }, { headers: { "cache-control": "no-store" } });
});
