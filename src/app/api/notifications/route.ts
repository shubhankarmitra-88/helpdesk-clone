import { listNotifications } from "@/features/notifications/server/service";
import { handleAuthed } from "@/shared/auth/route";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";

/** My notifications and how many are unread. */
export const GET = handleAuthed(async ({ user }) => json(await listNotifications(getDb(), user), { headers: { "cache-control": "no-store" } }));
