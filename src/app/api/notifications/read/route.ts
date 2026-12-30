import { markRead } from "@/features/notifications/server/service";
import { handleAuthed } from "@/shared/auth/route";
import { readJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";

/** Body: { ids: string[] } or { all: true }. */
export const POST = handleAuthed(async ({ request, user }) => {
  await markRead(getDb(), user, await readJsonObject(request));
  return json({ done: true }, { headers: { "cache-control": "no-store" } });
});
