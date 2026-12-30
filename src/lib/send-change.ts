/** Sends one change of a ticket to the API. No React here, so it is tested directly. */
export type ChangeResult =
  | { kind: "done" }
  | { kind: "busy" }
  | { kind: "error"; message: string; fields: Record<string, string[]>; stale: boolean };

const NOT_SENT = "Your change was not sent. Check your connection and try again.";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** One change at a time: a double click does nothing. */
export function createChangeSender(fetcher: Fetcher = (url, init) => fetch(url, init)) {
  let busy = false;

  return async (method: "POST" | "PATCH" | "DELETE", url: string, body: Record<string, unknown>): Promise<ChangeResult> => {
    if (busy) return { kind: "busy" };
    busy = true;
    try {
      const response = await fetcher(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (response.ok) return { kind: "done" };
      const { error } = (await response.json()) as { error?: { message?: unknown; fields?: Record<string, string[]> } };
      const message = typeof error?.message === "string" ? error.message : NOT_SENT;
      return { kind: "error", message, fields: error?.fields ?? {}, stale: response.status === 409 };
    } catch {
      return { kind: "error", message: NOT_SENT, fields: {}, stale: false };
    } finally {
      busy = false;
    }
  };
}
