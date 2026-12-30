import { handleAuthed } from "@/shared/auth/route";
import { readJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { editTicket } from "@/features/tickets/server/edit";
import { getTicket } from "@/features/tickets/server/service";

/**
 * One ticket, by its code (TN-000001). Anyone who may see it: the requester, the approver, the group's staff after
 * routing, an admin. The permission policy decides inside the service. Anyone else gets 404, as if it did not exist.
 */
export const GET = handleAuthed<RouteContext<"/api/tickets/[code]">>(async ({ user, context }) => {
  const { code } = await context.params;
  return json({ ticket: await getTicket(getDb(), user, code) }, { headers: { "cache-control": "no-store" } });
});

/** Edit by the requester. Body: { title, description, extra?, expectedVersion? }. */
export const PATCH = handleAuthed<RouteContext<"/api/tickets/[code]">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readJsonObject(request);
  return json({ ticket: await editTicket(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
