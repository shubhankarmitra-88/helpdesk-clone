import { handleAuthed } from "@/server/auth/route";
import { readJsonObject } from "@/server/body";
import { addComment, listComments } from "@/server/comments/service";
import { getDb } from "@/server/db";
import { json } from "@/server/http";

const NO_STORE = { "cache-control": "no-store" };

/** The comments of one request that the viewer may read, oldest first. */
export const GET = handleAuthed<RouteContext<"/api/tickets/[code]/comments">>(async ({ user, context }) => {
  const { code } = await context.params;
  return json({ comments: await listComments(getDb(), user, code) }, { headers: NO_STORE });
});

/** Body: { body, visibility: "PUBLIC" | "INTERNAL" }. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/comments">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  const body = await readJsonObject(request);
  return json({ comment: await addComment(getDb(), user, code, body) }, { status: 201, headers: NO_STORE });
});
