import { describe, expect, it } from "vitest";
import { FieldSchemaError, parseFieldSchema } from "@/features/catalog/server/field-schema";

const text = { key: "itemName", label: "Item name", type: "text", required: false, maxLength: 120 };
const area = { key: "justification", label: "Justification", type: "textarea", required: true, maxLength: 9900 };
const select = { key: "urgency", label: "Urgency", type: "select", required: true, options: [{ value: "standard", label: "Standard" }, { value: "expedited", label: "Expedited" }], defaultValue: "standard" };

const bad = (input: unknown) => {
  try {
    parseFieldSchema(input);
  } catch (e) {
    return e as FieldSchemaError;
  }
  throw new Error("expected parseFieldSchema to throw");
};

describe("parseFieldSchema: valid input", () => {
  it("accepts text, textarea and select fields and returns them unchanged", () => {
    const input = [text, area, select];
    expect(parseFieldSchema(input)).toEqual(input);
  });

  it("accepts no fields", () => {
    expect(parseFieldSchema([])).toEqual([]);
  });

  it("accepts a placeholder on text fields and no default on selects", () => {
    expect(parseFieldSchema([{ ...text, placeholder: "e.g. external monitor" }, { ...select, defaultValue: undefined }])).toHaveLength(2);
  });

  it("accepts the limits: maxLength 1 and 9900, 20 fields, 50 options", () => {
    expect(() => parseFieldSchema([{ ...text, maxLength: 1 }, { ...area, maxLength: 9900 }])).not.toThrow();
    expect(() => parseFieldSchema(Array.from({ length: 20 }, (_, i) => ({ ...text, key: `f${i}` })))).not.toThrow();
    expect(() => parseFieldSchema([{ ...select, defaultValue: undefined, options: Array.from({ length: 50 }, (_, i) => ({ value: `o${i}`, label: `O ${i}` })) }])).not.toThrow();
  });
});

describe("parseFieldSchema: invalid input", () => {
  it.each([
    ["not an array", { fields: [] }],
    ["null", null],
    ["a string", "text"],
    ["an array of strings", ["a"]],
    ["an unknown type", [{ ...text, type: "date" }]],
    ["a missing type", [{ key: "a", label: "A", required: true, maxLength: 5 }]],
    ["required is not a boolean", [{ ...text, required: "yes" }]],
    ["required is missing", [{ key: "a", label: "A", type: "text", maxLength: 5 }]],
    ["an extra property (strict)", [{ ...text, secret: 1 }]],
    ["21 fields", Array.from({ length: 21 }, (_, i) => ({ ...text, key: `f${i}` }))],
  ])("rejects %s", (_name, input) => {
    expect(bad(input)).toBeInstanceOf(FieldSchemaError);
  });

  it.each([["Item"], ["item name"], ["1item"], ["item_name"], ["item-name"], [""], ["a".repeat(41)]])("rejects the key %j", (key) => {
    expect(() => parseFieldSchema([{ ...text, key }])).toThrow(FieldSchemaError);
  });

  it.each([[0], [-1], [9901], [1.5], ["120"], [undefined]])("rejects maxLength %s", (maxLength) => {
    expect(() => parseFieldSchema([{ ...text, maxLength }])).toThrow(FieldSchemaError);
    expect(() => parseFieldSchema([{ ...area, maxLength }])).toThrow(FieldSchemaError);
  });

  it.each([[""], ["   "], ["x".repeat(61)]])("rejects the label %j", (label) => {
    expect(() => parseFieldSchema([{ ...text, label }])).toThrow(FieldSchemaError);
  });

  it("rejects duplicate keys and names the key", () => {
    const error = bad([text, { ...area, key: "itemName" }]);
    expect(error.message).toMatch(/itemName/);
    expect(error.message).toMatch(/duplicate/i);
  });

  it("rejects a select with no options, too many options, bad values or duplicate values", () => {
    expect(() => parseFieldSchema([{ ...select, options: [], defaultValue: undefined }])).toThrow(FieldSchemaError);
    expect(() => parseFieldSchema([{ ...select, defaultValue: undefined, options: Array.from({ length: 51 }, (_, i) => ({ value: `o${i}`, label: "x" })) }])).toThrow(FieldSchemaError);
    expect(() => parseFieldSchema([{ ...select, defaultValue: undefined, options: [{ value: "Read Only", label: "x" }] }])).toThrow(FieldSchemaError);
    expect(() => parseFieldSchema([{ ...select, defaultValue: undefined, options: [{ value: "a", label: "A" }, { value: "a", label: "B" }] }])).toThrow(/duplicate/i);
  });

  it("rejects a select default that is not one of the options", () => {
    expect(() => parseFieldSchema([{ ...select, defaultValue: "urgent" }])).toThrow(FieldSchemaError);
  });

  it("rejects options on a text field and maxLength on a select (strict per type)", () => {
    expect(() => parseFieldSchema([{ ...text, options: [] }])).toThrow(FieldSchemaError);
    expect(() => parseFieldSchema([{ ...select, maxLength: 5 }])).toThrow(FieldSchemaError);
  });

  it("lists where each problem is, and never repeats the bad value", () => {
    const error = bad([{ ...text, key: "SECRET-VALUE-123" }]);
    expect(error.message).toMatch(/\[0\]/);
    expect(error.message).not.toContain("SECRET-VALUE-123");
  });
});
