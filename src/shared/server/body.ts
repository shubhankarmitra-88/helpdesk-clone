import { AppError } from "@/shared/server/errors";

export const MAX_BODY_BYTES = 64 * 1024;

const isJson = (contentType: string | null) => {
  if (!contentType) return false;
  const [type] = contentType.split(";");
  return type.trim().toLowerCase() === "application/json";
};

/** Reads the body as bytes, and stops as soon as it is over the limit (a stream may have no content-length). */
export async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new AppError("PAYLOAD_TOO_LARGE", `The request body is larger than ${maxBytes} bytes.`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

const EMPTY_BYTES = new Set([0x20, 0x09, 0x0a, 0x0d]); // space, tab, line feed, carriage return
const isBlank = (bytes: Uint8Array) => bytes.every((b) => EMPTY_BYTES.has(b));

/** UTF-8 bytes to a JSON object. Errors never repeat what was sent. */
function parseJsonObject(bytes: Uint8Array): Record<string, unknown> {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new AppError("VALIDATION", "The request body is not valid JSON.");
  }
  if (text.trim() === "") throw new AppError("VALIDATION", "The request body is required.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new AppError("VALIDATION", "The request body is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new AppError("VALIDATION", "The request body must be a JSON object.");
  return parsed as Record<string, unknown>;
}

const tooLarge = (maxBytes: number) => new AppError("PAYLOAD_TOO_LARGE", `The request body is larger than ${maxBytes} bytes.`);

/**
 * Reads a JSON object from a request body, safely.
 * - The content type must be application/json (415 otherwise). It is checked before the body is read.
 * - The body may be at most `maxBytes` (default 64 KB, counted in bytes): 413 otherwise. A declared content-length that
 *   is too large is refused without reading, and a stream is cut off as soon as it passes the limit.
 * - It must be valid UTF-8 and valid JSON, and the top level must be an object: 400 otherwise.
 * Errors never repeat what was sent.
 */
export async function readJsonObject(request: Request, options: { maxBytes?: number } = {}): Promise<Record<string, unknown>> {
  const maxBytes = options.maxBytes ?? MAX_BODY_BYTES;
  if (!isJson(request.headers.get("content-type"))) throw new AppError("UNSUPPORTED_TYPE", "The request body must be application/json.");
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);
  return parseJsonObject(await readLimited(request, maxBytes));
}

/**
 * Like readJsonObject, but the body may be left out: no body, or only spaces, gives {}. Used by actions that need no
 * input (for example "approve"). A body that is there follows the same rules: JSON content type, size limit, valid JSON object.
 */
export async function readOptionalJsonObject(request: Request, options: { maxBytes?: number } = {}): Promise<Record<string, unknown>> {
  const maxBytes = options.maxBytes ?? MAX_BODY_BYTES;
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);
  const bytes = await readLimited(request, maxBytes);
  if (isBlank(bytes)) return {};
  if (!isJson(request.headers.get("content-type"))) throw new AppError("UNSUPPORTED_TYPE", "The request body must be application/json.");
  return parseJsonObject(bytes);
}
