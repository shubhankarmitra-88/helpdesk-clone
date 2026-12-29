import { handleAuthed } from "@/server/auth/route";
import { readOptionalJsonObject } from "@/server/body";
import { getDb } from "@/server/db";
import { json } from "@/server/http";
import { withdrawTicket } from "@/server/tickets/edit";

/** The requester takes the request back. Body (optional): { expectedVersion? }. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/withdraw">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readOptionalJsonObject(request);
  return json({ ticket: await withdrawTicket(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
