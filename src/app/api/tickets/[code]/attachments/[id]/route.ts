import { readAttachment, removeAttachment } from "@/features/attachments/server/service";
import { handleAuthed } from "@/shared/auth/route";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { getStorage } from "@/shared/server/storage";

// The plain name for old clients, and the real one (RFC 5987) for the others.
const disposition = (name: string) =>
  `attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

/** Download. Always saved as a file: an uploaded file must never run or show inside the app's own address. */
export const GET = handleAuthed<RouteContext<"/api/tickets/[code]/attachments/[id]">>(async ({ user, context }) => {
  const { code, id } = await context.params;
  const file = await readAttachment(getDb(), getStorage(), user, code, id);
  return new Response(file.bytes, {
    headers: {
      "content-type": file.mime,
      "content-length": String(file.bytes.length),
      "content-disposition": disposition(file.name),
      "x-content-type-options": "nosniff",
      "content-security-policy": "sandbox",
      "cache-control": "private, no-store",
    },
  });
});

export const DELETE = handleAuthed<RouteContext<"/api/tickets/[code]/attachments/[id]">>(async ({ user, context }) => {
  const { code, id } = await context.params;
  await removeAttachment(getDb(), user, code, id);
  return json({ deleted: true }, { headers: { "cache-control": "no-store" } });
});
