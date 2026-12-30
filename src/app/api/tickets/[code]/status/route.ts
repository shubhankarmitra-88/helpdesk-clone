import { handleAuthed } from "@/server/auth/route";
import { readOptionalJsonObject } from "@/server/body";
import { getDb } from "@/server/db";
import { json } from "@/server/http";
import { changeStatus } from "@/server/queue/actions";

/** Start, resolve or close. Body: { status, expectedVersion? }. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/status">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readOptionalJsonObject(request);
  return json({ ticket: await changeStatus(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
