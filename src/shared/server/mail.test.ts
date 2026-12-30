import { describe, expect, it, vi } from "vitest";
import { createMaileroo, MailError } from "@/shared/server/mail";

const mail = { to: { address: "a@x.example.com", name: "A" }, subject: "S".repeat(300), text: "body" };
const answer = (status: number, body: unknown) => vi.fn(async (_url: string, _init: RequestInit) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));
const send = (fetcher: ReturnType<typeof answer>) => createMaileroo("key-1", "desk@x.example.com", fetcher).send(mail);

describe("createMaileroo", () => {
  it("posts one email as Maileroo documents it, with the key in a header", async () => {
    const fetcher = answer(200, { success: true });
    await send(fetcher);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("https://smtp.maileroo.com/api/v2/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ authorization: "Bearer key-1", "content-type": "application/json" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body as string)).toEqual({
      from: { address: "desk@x.example.com", display_name: "Helpdesk" },
      to: [{ address: "a@x.example.com", display_name: "A" }],
      subject: "S".repeat(255),
      plain: "body",
      tracking: false,
    });
  });

  it("says whether trying again can help", async () => {
    for (const [status, body, permanent] of [[400, { success: false, message: "bad address" }, true], [200, { success: false, message: "no" }, true], [401, {}, false], [429, {}, false], [500, "oops", false]] as const) {
      const error = await send(answer(status, body)).catch((e: unknown) => e);
      expect(error, String(status)).toBeInstanceOf(MailError);
      expect((error as MailError).permanent, String(status)).toBe(permanent);
    }
    const offline = await send(vi.fn(async () => { throw new Error("offline"); })).catch((e: unknown) => e);
    expect((offline as MailError).permanent).toBe(false);
  });

  it("never puts the key in an error", async () => {
    const error = (await send(answer(401, { success: false, message: "bad key" })).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toContain("key-1");
  });
});
