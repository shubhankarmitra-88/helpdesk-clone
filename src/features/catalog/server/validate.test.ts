import { describe, expect, it } from "vitest";
import { CATALOG } from "@/features/catalog/server/catalog-data";
import type { FieldDef } from "@/features/catalog/server/field-schema";
import { validateExtra } from "@/features/catalog/server/validate";
import { AppError, type FieldErrors } from "@/shared/server/errors";

const fieldsOf = (key: string) => CATALOG.find((c) => c.key === key)!.fields;
const hardware = fieldsOf("hardware"); // itemName (text, optional, 120), justification (textarea, required, 9900), urgency (select, required, default standard)
const software = fieldsOf("software"); // software (text), licenseType (select, optional), why (textarea, required)

const errorOf = (fields: readonly FieldDef[], input: unknown, options?: { path?: string }): AppError => {
  try {
    validateExtra(fields, input, options);
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected validateExtra to throw");
};
const problems = (fields: readonly FieldDef[], input: unknown, options?: { path?: string }): FieldErrors => errorOf(fields, input, options).fields!;

const text = (extra: Partial<Extract<FieldDef, { type: "text" }>> = {}): FieldDef => ({ key: "name", label: "Name", type: "text", required: false, maxLength: 5, ...extra });
const area = (extra: Partial<Extract<FieldDef, { type: "textarea" }>> = {}): FieldDef => ({ key: "notes", label: "Notes", type: "textarea", required: false, maxLength: 20, ...extra });
const select = (extra: Partial<Extract<FieldDef, { type: "select" }>> = {}): FieldDef => ({
  key: "kind", label: "Kind", type: "select", required: false, options: [{ value: "a", label: "A" }, { value: "b-b", label: "B" }], ...extra,
});

describe("valid input", () => {
  it("accepts a full hardware request and returns trimmed values in schema order", () => {
    const out = validateExtra(hardware, { urgency: "expedited", justification: "  Needs more RAM\n", itemName: "  MacBook Pro " });
    expect(out).toEqual({ itemName: "MacBook Pro", justification: "Needs more RAM", urgency: "expedited" });
    expect(Object.keys(out)).toEqual(["itemName", "justification", "urgency"]);
  });

  it("leaves optional fields out when they are missing, null, empty or only spaces", () => {
    for (const itemName of [undefined, null, "", "   "]) {
      expect(validateExtra(hardware, { itemName, justification: "x", urgency: "standard" })).toEqual({ justification: "x", urgency: "standard" });
    }
    expect(validateExtra(hardware, { justification: "x", urgency: "standard" })).not.toHaveProperty("itemName");
  });

  it("accepts a category with no fields, with {} or nothing at all", () => {
    const none = fieldsOf("vpn");
    expect(validateExtra(none, {})).toEqual({});
    expect(validateExtra(none, undefined)).toEqual({});
    expect(validateExtra(none, null)).toEqual({});
  });

  it("applies a select default when the value is missing, null or empty", () => {
    for (const urgency of [undefined, null, ""]) {
      expect(validateExtra(hardware, { justification: "x", urgency })).toMatchObject({ urgency: "standard" });
    }
    expect(validateExtra(hardware, { justification: "x" })).toMatchObject({ urgency: "standard" });
  });

  it("does not let the default override a given value", () => {
    expect(validateExtra(hardware, { justification: "x", urgency: "expedited" })).toMatchObject({ urgency: "expedited" });
  });

  it("accepts every valid category sample, built from the catalog itself", () => {
    for (const c of CATALOG) {
      const sample: Record<string, string> = {};
      for (const f of c.fields) sample[f.key] = f.type === "select" ? f.options[0].value : "ok";
      expect(() => validateExtra(c.fields, sample), c.key).not.toThrow();
    }
  });

  it("does not change the input and returns a new plain object", () => {
    const input = { itemName: " a ", justification: " b ", urgency: "standard" };
    const copy = structuredClone(input);
    const out = validateExtra(hardware, input);
    expect(input).toEqual(copy);
    expect(out).not.toBe(input);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it("accepts text in any language, emoji and zero-width joiners", () => {
    const out = validateExtra([text({ maxLength: 50 }), area({ maxLength: 50 })], { name: "José 日本語 👩‍💻", notes: "naïve\ttab\nline 2" });
    expect(out).toEqual({ name: "José 日本語 👩‍💻", notes: "naïve\ttab\nline 2" });
  });
});

describe("required fields", () => {
  it("reports each missing required field, with the path extra.<key>", () => {
    expect(problems(hardware, {})).toEqual({ "extra.justification": ["is required"] }); // urgency has a default, itemName is optional
  });

  it.each([[undefined], [null], [""], ["   "], ["\n\t "]])("treats %j as missing for a required textarea", (value) => {
    expect(problems(software, { why: value })).toEqual({ "extra.why": ["is required"] });
  });

  it("requires a select that has no default", () => {
    expect(problems([select({ required: true })], {})).toEqual({ "extra.kind": ["is required"] });
    expect(problems([select({ required: true })], { kind: "" })).toEqual({ "extra.kind": ["is required"] });
  });

  it("is satisfied by a select default", () => {
    expect(validateExtra([select({ required: true, defaultValue: "a" })], {})).toEqual({ kind: "a" });
  });
});

describe("types: no coercion", () => {
  it.each([[5], [true], [["a"]], [{ a: 1 }], [0]])("rejects %j for a text field", (value) => {
    expect(problems([text()], { name: value })).toEqual({ "extra.name": ["must be text"] });
    expect(problems([area()], { notes: value })).toEqual({ "extra.notes": ["must be text"] });
  });

  it.each([[5], [true], [["a"]], [{ a: "a" }], [false]])("rejects %j for a select", (value) => {
    expect(problems([select()], { kind: value })).toEqual({ "extra.kind": ["must be one of: a, b-b"] });
  });
});

describe("length limits (counted in characters, after trimming)", () => {
  it("accepts exactly the limit and rejects one more, for text", () => {
    expect(validateExtra([text()], { name: "a".repeat(5) })).toEqual({ name: "aaaaa" });
    expect(problems([text()], { name: "a".repeat(6) })).toEqual({ "extra.name": ["must be at most 5 characters"] });
  });

  it("uses the limits of the reference form: 120 for short text, 9900 for long text", () => {
    expect(() => validateExtra(hardware, { itemName: "a".repeat(120), justification: "b".repeat(9900) })).not.toThrow();
    expect(problems(hardware, { itemName: "a".repeat(121), justification: "x" })).toEqual({ "extra.itemName": ["must be at most 120 characters"] });
    expect(problems(hardware, { justification: "b".repeat(9901) })).toEqual({ "extra.justification": ["must be at most 9900 characters"] });
  });

  it("does not count the spaces that trimming removes", () => {
    expect(validateExtra([text()], { name: "   aaaaa   " })).toEqual({ name: "aaaaa" });
  });

  it("counts an emoji as one character, not two", () => {
    expect(() => validateExtra([text({ maxLength: 3 })], { name: "😀😀😀" })).not.toThrow();
    expect(problems([text({ maxLength: 3 })], { name: "😀😀😀😀" })).toHaveProperty("extra.name");
  });

  it("uses the maxLength of the schema it is given", () => {
    expect(problems([text({ maxLength: 2 })], { name: "abc" })).toEqual({ "extra.name": ["must be at most 2 characters"] });
    expect(problems([area({ maxLength: 3 })], { notes: "abcd" })).toEqual({ "extra.notes": ["must be at most 3 characters"] });
  });

  it("rejects a huge value quickly, without throwing anything but a validation error", () => {
    const started = performance.now();
    const err = errorOf(hardware, { justification: "x".repeat(5_000_000) });
    expect(err.code).toBe("VALIDATION");
    expect(err.fields).toEqual({ "extra.justification": ["must be at most 9900 characters"] });
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("select values", () => {
  it("accepts an option value and nothing else", () => {
    expect(validateExtra([select()], { kind: "b-b" })).toEqual({ kind: "b-b" });
    expect(problems([select()], { kind: "c" })).toEqual({ "extra.kind": ["must be one of: a, b-b"] });
  });

  it("matches exactly: no case folding, no trimming (values are machine ids)", () => {
    expect(problems([select()], { kind: "A" })).toHaveProperty("extra.kind");
    expect(problems([select()], { kind: " a" })).toHaveProperty("extra.kind");
    expect(problems([select()], { kind: "a " })).toHaveProperty("extra.kind");
  });

  it("rejects the label of an option (only the value is accepted)", () => {
    expect(problems(hardware, { justification: "x", urgency: "Expedited" })).toHaveProperty("extra.urgency");
  });

  it("accepts an optional select when it is left out", () => {
    expect(validateExtra(software, { why: "x" })).toEqual({ why: "x" });
    expect(validateExtra(software, { why: "x", licenseType: "team" })).toEqual({ licenseType: "team", why: "x" });
  });
});

describe("characters that are not allowed", () => {
  it("rejects a NUL character (Postgres cannot store it)", () => {
    expect(problems([text()], { name: "a\u0000b" })).toEqual({ "extra.name": ["contains characters that are not allowed"] });
    expect(problems([area()], { notes: "a\u0000" })).toEqual({ "extra.notes": ["contains characters that are not allowed"] });
  });

  it.each([["\u0001"], ["\u0007"], ["\u001b"], ["\u007f"], ["\u000b"], ["\u000c"]])("rejects the control character %j", (c) => {
    expect(problems([area()], { notes: `a${c}b` })).toEqual({ "extra.notes": ["contains characters that are not allowed"] });
  });

  it("allows tabs and new lines in long text", () => {
    expect(validateExtra([area()], { notes: "a\tb\r\nc\nd" })).toEqual({ notes: "a\tb\r\nc\nd" });
  });

  it("rejects new lines and tabs in short (single-line) text", () => {
    for (const bad of ["a\nb", "a\rb", "a\tb"]) expect(problems([text({ maxLength: 20 })], { name: bad })).toEqual({ "extra.name": ["must be a single line"] });
  });

  it("checks characters before length, so a long value with a NUL reports the NUL", () => {
    expect(problems([text({ maxLength: 3 })], { name: "abcdefgh\u0000" })).toEqual({ "extra.name": ["contains characters that are not allowed"] });
  });
});

describe("unknown fields", () => {
  it("rejects a key that is not in the schema", () => {
    expect(problems(hardware, { justification: "x", hack: "y" })).toEqual({ "extra.hack": ["is not a field of this request type"] });
  });

  it("rejects any key when the category has no fields", () => {
    expect(problems(fieldsOf("vpn"), { anything: 1 })).toEqual({ "extra.anything": ["is not a field of this request type"] });
  });

  it("does not trust inherited names: prototype keys are unknown, and nothing is polluted", () => {
    const input = JSON.parse('{"__proto__": {"polluted": true}, "constructor": "x", "toString": "y", "justification": "ok"}');
    expect(Object.keys(problems(hardware, input)).sort()).toEqual(["extra.__proto__", "extra.constructor", "extra.toString"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("reads only the input's own properties, even when a field is called 'constructor' or 'toString'", () => {
    const risky: FieldDef[] = [text({ key: "constructor", required: true }), text({ key: "toString" })];
    expect(problems(risky, {})).toEqual({ "extra.constructor": ["is required"] }); // not "must be text" (the inherited function)
    expect(validateExtra(risky, { constructor: "ok" })).toEqual({ constructor: "ok" });
    expect(validateExtra([text({ key: "toString" })], { toString: "ok" })).toEqual({ toString: "ok" });
  });

  it("caps the list: 20 unknown keys are named, the rest are counted", () => {
    const many = Object.fromEntries(Array.from({ length: 10_000 }, (_, i) => [`k${i}`, i]));
    const fields = problems(fieldsOf("vpn"), many);
    const keys = Object.keys(fields);
    expect(keys.length).toBeLessThanOrEqual(21);
    expect(fields.extra.join(" ")).toContain("9980 more unknown fields");
  });

  it("shortens a very long unknown key in the error", () => {
    const longKey = "k".repeat(5000);
    const keys = Object.keys(problems(fieldsOf("vpn"), { [longKey]: 1 }));
    expect(keys).toHaveLength(1);
    expect(keys[0].length).toBeLessThan(80);
    expect(keys[0].startsWith("extra.kkkk")).toBe(true);
  });
});

describe("what counts as an object", () => {
  it.each([["a string", "text"], ["a number", 5], ["true", true], ["an array", []], ["an array with items", [1]]])("rejects %s", (_n, input) => {
    expect(problems(hardware, input)).toEqual({ extra: ["must be an object"] });
  });

  it.each([["a Date", new Date()], ["a Map", new Map()], ["a class instance", new (class Foo {})()]])("rejects %s (only plain objects)", (_n, input) => {
    expect(problems(hardware, input)).toEqual({ extra: ["must be an object"] });
  });

  it("accepts an object without a prototype", () => {
    const input = Object.assign(Object.create(null), { justification: "x" });
    expect(validateExtra(hardware, input)).toMatchObject({ justification: "x" });
  });
});

describe("the error", () => {
  it("is a VALIDATION AppError (400) with a fixed message and the problems per field", () => {
    const err = errorOf(hardware, {});
    expect(err).toBeInstanceOf(AppError);
    expect([err.code, err.status, err.message]).toEqual(["VALIDATION", 400, "Some fields are not valid."]);
    expect(err.fields).toEqual({ "extra.justification": ["is required"] });
  });

  it("reports every problem at once, not only the first", () => {
    const fields = problems(hardware, { itemName: 5, urgency: "urgent", hack: true });
    expect(Object.keys(fields).sort()).toEqual(["extra.hack", "extra.itemName", "extra.justification", "extra.urgency"]);
  });

  it("uses the path prefix the caller asks for", () => {
    expect(Object.keys(problems(hardware, { hack: 1 }, { path: "ticket.extra" })).sort()).toEqual(["ticket.extra.hack", "ticket.extra.justification"]);
    expect(problems(hardware, 5, { path: "body" })).toEqual({ body: ["must be an object"] });
  });

  it("never repeats the value that was sent", () => {
    const err = errorOf(hardware, { itemName: "SECRET-VALUE-123".repeat(20), justification: ["SECRET-VALUE-123"], urgency: "SECRET-VALUE-123" });
    expect(JSON.stringify(err.fields)).not.toContain("SECRET-VALUE-123");
  });
});
