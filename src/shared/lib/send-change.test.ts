import { describe, expect, it, vi } from "vitest";
import { createChangeSender } from "@/shared/lib/send-change";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
const reply = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status });

describe("createChangeSender", () => {
  it("sends the method, the address and a JSON body", async () => {
    const fetcher = vi.fn<Fetcher>(reply(200, {}));
    expect(await createChangeSender(fetcher)("PATCH", "/api/tickets/TN-000001", { title: "t" })).toEqual({ kind: "done" });
    const [url, init] = fetcher.mock.calls[0]!;
    expect([url, init.method, init.body]).toEqual(["/api/tickets/TN-000001", "PATCH", '{"title":"t"}']);
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
  });
  it("sends one change for two clicks, and can send again after it", async () => {
    let release!: (r: Response) => void;
    const fetcher = vi.fn<Fetcher>(() => new Promise((resolve) => (release = resolve)));
    const send = createChangeSender(fetcher);
    const first = send("POST", "/x", {});
    expect(await send("POST", "/x", {})).toEqual({ kind: "busy" });
    release(new Response("{}"));
    await first;
    void send("POST", "/x", {});
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("gives the field errors, and marks a conflict as stale", async () => {
    const invalid = createChangeSender(reply(400, { error: { message: "No.", fields: { title: ["is required"] } } }));
    expect(await invalid("PATCH", "/x", {})).toEqual({ kind: "error", message: "No.", fields: { title: ["is required"] }, stale: false });
    const stale = createChangeSender(reply(409, { error: { message: "Changed." } }));
    expect(await stale("PATCH", "/x", {})).toEqual({ kind: "error", message: "Changed.", fields: {}, stale: true });
  });
  it("has a plain message when nothing readable comes back", async () => {
    const send = createChangeSender(async () => Promise.reject(new TypeError("offline")));
    const expected = { kind: "error", message: "Your change was not sent. Check your connection and try again.", fields: {}, stale: false };
    expect(await send("POST", "/x", {})).toEqual(expected);
    expect(await send("POST", "/x", {})).toEqual(expected);
  });
});
