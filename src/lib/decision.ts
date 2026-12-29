/** Sends an approver's decision. No React here, so it is tested directly. */
export type DecisionAction = "approve" | "request-changes" | "reject";

export type DecisionResult = { kind: "done" } | { kind: "busy" } | { kind: "error"; message: string; stale: boolean };

const NOT_SENT = "Your decision was not sent. Check your connection and try again.";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** One decision at a time: a double click does nothing. */
export function createDecider(fetcher: Fetcher = (url, init) => fetch(url, init)) {
  let busy = false;

  return async (code: string, action: DecisionAction, version: number, reason: string): Promise<DecisionResult> => {
    if (busy) return { kind: "busy" };
    busy = true;
    try {
      // The version stops a decision on a request that changed after the page was loaded.
      const response = await fetcher(`/api/tickets/${encodeURIComponent(code)}/${action}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: version, ...(action === "approve" ? {} : { reason }) }),
      });
      if (response.ok) return { kind: "done" };
      const { error } = (await response.json()) as { error?: { message?: unknown; fields?: { reason?: string[] } } };
      const reasonErrors = error?.fields?.reason;
      const message = reasonErrors ? `Reason ${reasonErrors.join(" ")}` : typeof error?.message === "string" ? error.message : NOT_SENT;
      return { kind: "error", message, stale: response.status === 409 };
    } catch {
      return { kind: "error", message: NOT_SENT, stale: false };
    } finally {
      busy = false;
    }
  };
}
