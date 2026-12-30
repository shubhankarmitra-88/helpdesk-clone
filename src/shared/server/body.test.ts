import { describe, expect, it } from "vitest";
import { MAX_BODY_BYTES, readJsonObject, readOptionalJsonObject } from "@/shared/server/body";
import { AppError } from "@/shared/server/errors";

const post = (body: BodyInit | null, headers: Record<string, string> = { "content-type": "application/json" }, extra: RequestInit = {}) =>
  new Request("http://localhost/api/x", { method: "POST", body, headers, ...extra });
const json = (value: unknown, headers?: Record<string, string>) => post(JSON.stringify(value), headers);
const fail = async (request: Request, max?: number): Promise<AppError> => {
  try {
    await readJsonObject(request, max === undefined ? undefined : { maxBytes: max });
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected readJsonObject to throw");
};
const stream = (chunks: Uint8Array[]) => {
  let i = 0;
  let pulled = 0;
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i < chunks.length) {
        pulled += chunks[i].length;
        controller.enqueue(chunks[i++]);
      } else controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
  return { body, pulled: () => pulled, cancelled: () => cancelled };
};

describe("readJsonObject: valid bodies", () => {
  it("returns the parsed object", async () => {
    expect(await readJsonObject(json({ title: "Laptop", n: 5, nested: { a: [1, 2] } }))).toEqual({ title: "Laptop", n: 5, nested: { a: [1, 2] } });
  });

  it.each([["application/json"], ["application/json; charset=utf-8"], ["Application/JSON"], ["application/json;charset=UTF-8"]])("accepts the content type %s", async (type) => {
    await expect(readJsonObject(json({ a: 1 }, { "content-type": type }))).resolves.toEqual({ a: 1 });
  });

  it("reads text in any language", async () => {
    expect(await readJsonObject(json({ t: "José 日本語 👩‍💻" }))).toEqual({ t: "José 日本語 👩‍💻" });
  });

  it("keeps a __proto__ key as plain data (the validators treat it as an unknown field)", async () => {
    const parsed = await readJsonObject(post('{"__proto__": {"polluted": true}, "a": 1}'));
    expect(Object.keys(parsed)).toEqual(["__proto__", "a"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("joins a body that arrives in several pieces, even when a character is split between two pieces", async () => {
    const bytes = new TextEncoder().encode('{"t":"a😀b","n":42}');
    const cut = bytes.indexOf(0xf0) + 2; // in the middle of the 4-byte emoji
    const { body } = stream([bytes.slice(0, 5), bytes.slice(5, cut), bytes.slice(cut)]);
    await expect(readJsonObject(post(body, { "content-type": "application/json" }, { duplex: "half" } as RequestInit))).resolves.toEqual({ t: "a😀b", n: 42 });
  });

  it("accepts a body of exactly the limit, and exposes a limit of 64 KB", async () => {
    expect(MAX_BODY_BYTES).toBe(65536);
    const filler = "x".repeat(MAX_BODY_BYTES - '{"t":""}'.length);
    const body = `{"t":"${filler}"}`;
    expect(new TextEncoder().encode(body).length).toBe(MAX_BODY_BYTES);
    await expect(readJsonObject(post(body))).resolves.toMatchObject({ t: filler });
  });
});

describe("readJsonObject: content type", () => {
  it.each([["text/plain"], ["application/x-www-form-urlencoded"], ["multipart/form-data; boundary=x"], ["application/jsonp"], ["text/json"], ["application/json-patch"], [""]])("refuses %j with 415", async (type) => {
    const error = await fail(post("{}", type ? { "content-type": type } : {}));
    expect([error.code, error.status]).toEqual(["UNSUPPORTED_TYPE", 415]);
  });

  it("checks the content type before reading the body", async () => {
    const request = post("{}", { "content-type": "text/plain" });
    await fail(request);
    expect(request.bodyUsed).toBe(false);
  });
});

describe("readJsonObject: size", () => {
  it("refuses one byte over the limit with 413", async () => {
    const body = `{"t":"${"x".repeat(MAX_BODY_BYTES - '{"t":""}'.length + 1)}"}`;
    const error = await fail(post(body));
    expect([error.code, error.status]).toEqual(["PAYLOAD_TOO_LARGE", 413]);
  });

  it("counts bytes, not characters: 20,000 emoji are 80,000 bytes", async () => {
    expect((await fail(json({ t: "😀".repeat(20_000) }))).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("accepts a declared content-length equal to the limit, and refuses one byte more", async () => {
    const filler = "x".repeat(MAX_BODY_BYTES - '{"t":""}'.length);
    const body = `{"t":"${filler}"}`;
    await expect(readJsonObject(post(body, { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES) }))).resolves.toBeDefined();
    expect((await fail(post("{}", { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) }))).code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("refuses by the content-length header without reading the body", async () => {
    const request = post("{}", { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) });
    expect((await fail(request)).code).toBe("PAYLOAD_TOO_LARGE");
    expect(request.bodyUsed).toBe(false);
  });

  it("stops reading a stream that has no content-length once it is over the limit", async () => {
    const chunk = new Uint8Array(16 * 1024).fill(120);
    const { body, pulled, cancelled } = stream(Array.from({ length: 400 }, () => chunk)); // 6.4 MB on offer
    const error = await fail(post(body, { "content-type": "application/json" }, { duplex: "half" } as RequestInit));
    expect(error.code).toBe("PAYLOAD_TOO_LARGE");
    expect(cancelled()).toBe(true); // the sender is told to stop, the connection is not kept busy
    expect(pulled()).toBeLessThan(MAX_BODY_BYTES + 4 * chunk.length * 4); // it did not read the whole 6.4 MB
  });

  it("uses the limit it is given", async () => {
    expect((await fail(json({ t: "x".repeat(50) }), 20)).code).toBe("PAYLOAD_TOO_LARGE");
    await expect(readJsonObject(json({ t: "x" }), { maxBytes: 20 })).resolves.toEqual({ t: "x" });
  });
});

describe("readJsonObject: bad JSON", () => {
  it.each([["{"], ["{'a': 1}"], ['{"a": 1,}'], ["not json"], ['{"a": undefined}']])("refuses %j with 400", async (text) => {
    const error = await fail(post(text));
    expect([error.code, error.status, error.message]).toEqual(["VALIDATION", 400, "The request body is not valid JSON."]);
  });

  it("accepts a UTF-8 byte-order mark at the start (some Windows tools add one)", async () => {
    await expect(readJsonObject(post("\u{feff}{\"a\":1}"))).resolves.toEqual({ a: 1 });
  });

  it("refuses bytes that are not valid UTF-8", async () => {
    const error = await fail(post(new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0xfe, 0x22, 0x7d])));
    expect(error.message).toBe("The request body is not valid JSON.");
  });

  it.each([[""], ["   "], [null]])("refuses an empty body %j", async (body) => {
    expect((await fail(post(body as BodyInit | null))).message).toBe("The request body is required.");
  });

  it.each([["[]"], ["[1]"], ['"text"'], ["5"], ["true"], ["null"]])("refuses %s: the body must be a JSON object", async (text) => {
    expect((await fail(post(text))).message).toBe("The request body must be a JSON object.");
  });

  it("never repeats what was sent", async () => {
    const error = await fail(post('{"password": "SECRET-VALUE-123", oops'));
    expect(JSON.stringify([error.message, error.fields])).not.toContain("SECRET-VALUE-123");
  });
});

describe("readOptionalJsonObject (a body that may be left out, like the one of 'approve')", () => {
  const optional = (request: Request) => readOptionalJsonObject(request);

  it("returns {} when there is no body at all, with or without a content type", async () => {
    expect(await optional(new Request("http://localhost/api/x", { method: "POST" }))).toEqual({});
    expect(await optional(post(null, {}))).toEqual({});
    expect(await optional(post(null))).toEqual({});
  });

  it("returns {} for a body that is only spaces or empty text", async () => {
    expect(await optional(post("", {}))).toEqual({});
    expect(await optional(post("   \n", { "content-type": "application/json" }))).toEqual({});
  });

  it("reads a JSON object when there is one, with the same rules as readJsonObject", async () => {
    expect(await optional(json({ expectedVersion: 3 }))).toEqual({ expectedVersion: 3 });
    await expect(optional(post("[1]"))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(optional(post("{oops"))).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(optional(post("{}", { "content-type": "text/plain" }))).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });

  it("still refuses a body that is too large", async () => {
    await expect(optional(post(`{"t":"${"x".repeat(MAX_BODY_BYTES)}"}`))).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });

  it("refuses by the declared content-length without reading the body", async () => {
    const request = post("{}", { "content-type": "application/json", "content-length": String(MAX_BODY_BYTES + 1) });
    await expect(optional(request)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
    expect(request.bodyUsed).toBe(false);
  });

  it("still refuses a stream that grows past the limit, even without a content type that says so", async () => {
    const chunk = new Uint8Array(16 * 1024).fill(120);
    const { body } = stream(Array.from({ length: 100 }, () => chunk));
    await expect(optional(post(body, { "content-type": "application/json" }, { duplex: "half" } as RequestInit))).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });

  it("does not hide a body that is present but has the wrong content type behind the 'no body' answer", async () => {
    await expect(optional(post("hello", { "content-type": "text/plain" }))).rejects.toMatchObject({ code: "UNSUPPORTED_TYPE" });
  });
});
