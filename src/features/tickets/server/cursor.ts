import { AppError } from "@/shared/server/errors";

/**
 * The position in a list of tickets, newest first: the time and the id of the last ticket of the previous page.
 * It is opaque text for the client, and it is checked strictly when it comes back (nobody can use it to inject anything).
 */
export type Cursor = { createdAt: Date; id: string };

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MAX_LENGTH = 200;

const invalid = () => new AppError("VALIDATION", "Some fields are not valid.", { fields: { cursor: ["is not valid"] } });

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ t: cursor.createdAt.toISOString(), i: cursor.id })).toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  if (value.length === 0 || value.length > MAX_LENGTH || !BASE64URL.test(value)) throw invalid();
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw invalid();
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw invalid();
  const keys = Object.keys(parsed).sort();
  if (keys.length !== 2 || keys[0] !== "i" || keys[1] !== "t") throw invalid();
  const { t, i } = parsed as { t: unknown; i: unknown };
  if (typeof t !== "string" || typeof i !== "string" || !ISO.test(t) || !UUID.test(i)) throw invalid();
  const createdAt = new Date(t);
  if (Number.isNaN(createdAt.getTime()) || createdAt.toISOString() !== t) throw invalid();
  return { createdAt, id: i };
}
