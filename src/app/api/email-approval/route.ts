import { approveByLink } from "@/features/approvals/server/links";
import { readJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { AppError } from "@/shared/server/errors";
import { handle, json } from "@/shared/server/http";

/**
 * PUBLIC on purpose (see features/approvals/server/links.ts): the token is the proof. Body: { token, expectedVersion? }.
 * The token is in the body, not in the address, so it is not written to the log.
 */
export const POST = handle(async (request) => {
  const { token, expectedVersion, ...rest } = await readJsonObject(request);
  const version = expectedVersion === undefined || (typeof expectedVersion === "number" && Number.isInteger(expectedVersion) && expectedVersion >= 1);
  if (typeof token !== "string" || !version || Object.keys(rest).length > 0) throw new AppError("VALIDATION", "Send the token of the link.");
  return json(await approveByLink(getDb(), token, { expectedVersion: expectedVersion as number | undefined }), { headers: { "cache-control": "no-store" } });
});
