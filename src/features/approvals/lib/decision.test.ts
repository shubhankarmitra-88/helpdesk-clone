import { describe, expect, it, vi } from "vitest";
import { createDecider } from "@/features/approvals/lib/decision";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

describe("createDecider", () => {
  it.each([
    ["approve", "", "/api/tickets/TN-000001/approve", { expectedVersion: 3 }],
    ["reject", "No budget", "/api/tickets/TN-000001/reject", { expectedVersion: 3, reason: "No budget" }],
    ["request-changes", "Say which model", "/api/tickets/TN-000001/request-changes", { expectedVersion: 3, reason: "Say which model" }],
  ] as const)("%s", async (action, reason, url, body) => {
    const fetcher = vi.fn<Fetcher>(reply(200, { ticket: {} }));
    expect(await createDecider(fetcher)("TN-000001", action, 3, reason)).toEqual({ kind: "done" });
    const [to, init] = fetcher.mock.calls[0]!;
    expect(to).toBe(url);
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(JSON.parse(init.body as string)).toEqual(body);
  });
  it("sends one decision for two clicks", async () => {
    let release!: (r: Response) => void;
    const fetcher = vi.fn<Fetcher>(() => new Promise((resolve) => (release = resolve)));
    const decide = createDecider(fetcher);
    const first = decide("TN-000001", "approve", 1, "");
    expect(await decide("TN-000001", "approve", 1, "")).toEqual({ kind: "busy" });
    release(new Response("{}", { status: 200 }));
    await first;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("gives the error of the reason field", async () => {
    const decide = createDecider(reply(400, { error: { message: "Some fields are not valid.", fields: { reason: ["is required"] } } }));
    expect(await decide("TN-000001", "reject", 1, "")).toEqual({ kind: "error", message: "Reason is required", stale: false });
  });
  it("marks a change by another person as stale, so the page can reload", async () => {
    const decide = createDecider(reply(409, { error: { message: "The ticket changed." } }));
    expect(await decide("TN-000001", "approve", 1, "")).toEqual({ kind: "error", message: "The ticket changed.", stale: true });
  });
  it("has a plain message when nothing readable comes back", async () => {
    const decide = createDecider(async () => Promise.reject(new TypeError("offline")));
    const expected = { kind: "error", message: "Your decision was not sent. Check your connection and try again.", stale: false };
    expect(await decide("TN-000001", "approve", 1, "")).toEqual(expected);
    expect(await decide("TN-000001", "approve", 1, "")).toEqual(expected); // not left busy
  });
});
