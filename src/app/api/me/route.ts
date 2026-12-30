import { handleAuthed } from "@/shared/auth/route";
import { json } from "@/shared/server/http";

/** Who am I. The client uses it to show the signed-in user. Returns only these fields. */
export const GET = handleAuthed(async ({ user }) => {
  const { id, name, email, roles, groupId } = user;
  return json({ id, name, email, roles, groupId }, { headers: { "cache-control": "no-store" } });
});
