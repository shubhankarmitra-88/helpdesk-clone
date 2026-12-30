import { MAX_FILE_BYTES } from "@/features/attachments/server/rules";
import { addAttachment, listAttachments } from "@/features/attachments/server/service";
import { handleAuthed } from "@/shared/auth/route";
import { readLimited } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { json } from "@/shared/server/http";
import { getStorage } from "@/shared/server/storage";

const NO_STORE = { "cache-control": "no-store" };

/** The files of one request. */
export const GET = handleAuthed<RouteContext<"/api/tickets/[code]/attachments">>(async ({ user, context }) => {
  const { code } = await context.params;
  return json({ attachments: await listAttachments(getDb(), user, code) }, { headers: NO_STORE });
});

/**
 * One file: the bytes are the body (application/octet-stream), the name is `?name=`.
 * proxy.ts skips this path: Next.js would keep only the first 10 MB of the body and say nothing.
 */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/attachments">>(async ({ request, user, context }) => {
  const { code } = await context.params;
  if (request.headers.get("content-type") !== "application/octet-stream") throw new AppError("UNSUPPORTED_TYPE", "The request body must be application/octet-stream.");
  const name = new URL(request.url).searchParams.get("name");
  if (!name) throw new AppError("VALIDATION", "The file name is missing.");

  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > MAX_FILE_BYTES) throw new AppError("PAYLOAD_TOO_LARGE", "The file is larger than 25 MB.");
  const bytes = await readLimited(request, MAX_FILE_BYTES);
  // Never keep a file that arrived cut short.
  if (declared !== null && Number(declared) !== bytes.length) throw new AppError("VALIDATION", "The file did not arrive completely. Try again.");

  return json({ attachment: await addAttachment(getDb(), getStorage(), user, code, { name, bytes }) }, { status: 201, headers: NO_STORE });
});
