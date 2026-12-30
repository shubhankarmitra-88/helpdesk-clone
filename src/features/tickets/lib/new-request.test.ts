import { describe, expect, it, vi } from "vitest";
import { createSender, emptyDraft, isDirty, newKey, readCreatedCode, selectCategory, toRequestBody, type Draft, type FormCategory } from "@/features/tickets/lib/new-request";

const hardware: FormCategory = {
  key: "hardware", name: "Hardware Request", icon: "laptop", needsApproval: true,
  subCategories: [{ key: "laptop", name: "Laptop" }],
  fields: [
    { key: "itemName", label: "Item name", type: "text", required: false, maxLength: 120 },
    { key: "urgency", label: "Urgency", type: "select", required: true, options: [{ value: "standard", label: "Standard" }, { value: "expedited", label: "Expedited" }], defaultValue: "standard" },
  ],
};
const draft = (over: Partial<Draft> = {}): Draft => ({ ...emptyDraft(), ...over });
const ok = (code = "TN-000007") => new Response(JSON.stringify({ ticket: { code } }), { status: 201 });
const fail = (status: number, error: object) => new Response(JSON.stringify({ error }), { status });

describe("draft", () => {
  it("starts empty with medium priority", () => {
    expect(emptyDraft()).toEqual({ categoryKey: "", subCategoryKey: "", title: "", description: "", priority: "MEDIUM", extra: {} });
  });
  it("is not dirty until something differs from empty", () => {
    expect(isDirty(emptyDraft())).toBe(false);
    for (const over of [{ categoryKey: "vpn" }, { subCategoryKey: "x" }, { title: "a" }, { description: "a" }, { priority: "LOW" as const }, { extra: { itemName: "a" } }]) {
      expect(isDirty(draft(over))).toBe(true);
    }
    expect(isDirty(draft({ extra: { itemName: "" } }))).toBe(false);
  });
  it("drops the sub-category and the extra fields when the category changes, and keeps the text", () => {
    const next = selectCategory(draft({ categoryKey: "hardware", subCategoryKey: "laptop", title: "t", extra: { itemName: "x" } }), "vpn");
    expect(next).toEqual(draft({ categoryKey: "vpn", title: "t" }));
  });
  it("keeps everything when the same category is chosen again", () => {
    const before = draft({ categoryKey: "hardware", subCategoryKey: "laptop", extra: { itemName: "x" } });
    expect(selectCategory(before, "hardware")).toBe(before);
  });
});

describe("toRequestBody", () => {
  it("sends only the fields of the category, with a default for an untouched select", () => {
    const body = toRequestBody(draft({ categoryKey: "hardware", subCategoryKey: "laptop", title: "t", description: "d", extra: { itemName: "screen", old: "x" } }), hardware);
    expect(body).toEqual({ categoryKey: "hardware", subCategoryKey: "laptop", title: "t", description: "d", priority: "MEDIUM", extra: { itemName: "screen", urgency: "standard" } });
  });
  it("does not send a field that has no value", () => {
    const body = toRequestBody(draft({ categoryKey: "hardware", extra: { itemName: "" } }), hardware);
    expect(body.extra).toEqual({ urgency: "standard" });
  });
  it("leaves out empty sub-category, empty values and an unknown category", () => {
    expect(toRequestBody(draft({ title: "t" }), undefined)).toEqual({ title: "t", description: "", priority: "MEDIUM" });
  });
});

describe("newKey", () => {
  it("is different each time and accepted by the API", () => {
    const a = newKey();
    expect(a).toMatch(/^[A-Za-z0-9_.:-]{1,128}$/);
    expect(newKey()).not.toBe(a);
  });
});

describe("createSender", () => {
  it("calls the API once for two clicks at the same moment", async () => {
    let release!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => (release = resolve)));
    const send = createSender(fetcher);
    const first = send({ title: "a" });
    expect(await send({ title: "a" })).toEqual({ kind: "busy" });
    release(ok());
    expect(await first).toEqual({ kind: "created", code: "TN-000007" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("posts JSON with an idempotency key", async () => {
    const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => ok());
    await createSender(fetcher)({ title: "a" });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe("/api/tickets");
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"title":"a"}');
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(new Headers(init.headers).get("idempotency-key")).toBeTruthy();
  });
  it("reuses the key when the same request is sent again, and not for a changed or a finished request", async () => {
    const keys: (string | null)[] = [];
    let n = 0;
    const send = createSender(async (_url, init) => {
      keys.push(new Headers(init.headers).get("idempotency-key"));
      if (++n === 1) throw new TypeError("offline");
      return ok();
    });
    await send({ title: "a" });
    await send({ title: "a" }); // retry: same key
    await send({ title: "a" }); // a new request after success: new key
    await send({ title: "b" });
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[1]);
    expect(keys[3]).not.toBe(keys[2]);
  });
  it("uses a new key for a changed request after a failure", async () => {
    const keys: (string | null)[] = [];
    const send = createSender(async (_url, init) => {
      keys.push(new Headers(init.headers).get("idempotency-key"));
      throw new TypeError("offline");
    });
    await send({ title: "a" });
    await send({ title: "b" });
    expect(keys[1]).not.toBe(keys[0]);
  });
  it("returns the field errors of the server", async () => {
    const send = createSender(async () => fail(400, { code: "VALIDATION", message: "Some fields are not valid.", fields: { title: ["is required"] } }));
    expect(await send({})).toEqual({ kind: "invalid", fields: { title: ["is required"] }, message: "Some fields are not valid." });
  });
  it("returns the message of another error, and can send again", async () => {
    const send = createSender(async () => fail(409, { code: "NO_APPROVER", message: "Nobody can approve." }));
    expect(await send({})).toEqual({ kind: "error", message: "Nobody can approve." });
    expect(await send({})).toEqual({ kind: "error", message: "Nobody can approve." });
  });
  it("does not report a ticket when the status is an error", async () => {
    const send = createSender(async () => new Response(JSON.stringify({ ticket: { code: "TN-000001" }, error: { message: "No." } }), { status: 500 }));
    expect(await send({})).toEqual({ kind: "error", message: "No." });
  });
  it("has a plain message when the answer cannot be read or the network fails", async () => {
    for (const fetcher of [async () => new Response("<html>", { status: 502 }), async () => new Response("{}", { status: 201 }), async () => Promise.reject(new TypeError("x"))]) {
      const result = await createSender(fetcher)({});
      expect(result).toEqual({ kind: "error", message: "The request was not sent. Check your connection and try again." });
    }
  });
});

describe("readCreatedCode", () => {
  it("accepts a ticket number only", () => {
    expect(readCreatedCode("TN-000001")).toBe("TN-000001");
    expect(readCreatedCode("TN-1234567")).toBe("TN-1234567");
    for (const bad of [undefined, "", "TN-1", "tn-000001", "TN-000001 x", "x TN-000001", "<b>", ["TN-000001"]]) expect(readCreatedCode(bad)).toBeNull();
  });
});
