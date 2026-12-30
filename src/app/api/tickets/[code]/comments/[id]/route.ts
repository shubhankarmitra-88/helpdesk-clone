import { handleAuthed } from "@/shared/auth/route";
import { readJsonObject } from "@/shared/server/body";
import { deleteComment, editComment } from "@/features/comments/server/service";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";

const NO_STORE = { "cache-control": "no-store" };

/** The author changes a comment, for 5 minutes. Body: { body }. */
export const PATCH = handleAuthed<RouteContext<"/api/tickets/[code]/comments/[id]">>(async ({ request, user, context }) => {
  const { code, id } = await context.params;
  const body = await readJsonObject(request);
  return json({ comment: await editComment(getDb(), user, code, id, body) }, { headers: NO_STORE });
});

/** The author removes a comment, for 5 minutes. */
export const DELETE = handleAuthed<RouteContext<"/api/tickets/[code]/comments/[id]">>(async ({ user, context }) => {
  const { code, id } = await context.params;
  await deleteComment(getDb(), user, code, id);
  return json({ deleted: true }, { headers: NO_STORE });
});
