export const REQUEST_ID_HEADER = "x-request-id";

// Accept an id from a proxy only if it is short and plain. Otherwise log injection is possible.
const SAFE_REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

export function resolveRequestId(incoming: string | null): string {
  return incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : crypto.randomUUID();
}
