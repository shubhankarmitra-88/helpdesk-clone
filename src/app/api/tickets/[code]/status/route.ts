import { handleAuthed } from "@/shared/auth/route";
import { readOptionalJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { changeStatus } from "@/features/queue/server/actions";

/** Start, resolve or close. Body: { status, expectedVersion? }. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/status">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readOptionalJsonObject(request);
  return json({ ticket: await changeStatus(getDb(), user, code, body) }, { headers: { "cache-control": "no-store" } });
});
