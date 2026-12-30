import { handleAuthed } from "@/shared/auth/route";
import { readOptionalJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { withdrawTicket } from "@/features/tickets/server/edit";

/** The requester takes the request back. Body (optional): { expectedVersion? }. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/withdraw">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readOptionalJsonObject(request);
  return json({ ticket: await withdrawTicket(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
