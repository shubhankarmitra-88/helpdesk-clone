import type { FieldDef } from "@/server/catalog/field-schema";
import { AppError, type FieldErrors } from "@/server/errors";

/**
 * Checks the values of a ticket's extra fields against the field definitions of its category
 * (docs/product/PRD.md §3.6, definitions in src/server/catalog/field-schema.ts).
 *
 * Rules:
 * - Only the fields of the category are allowed. Any other key is an error.
 * - Required fields must have a value. Empty text, only spaces, null and a missing key all count as "no value".
 * - Text is trimmed. Length is counted in characters (an emoji is one), after trimming.
 * - No type coercion: a number is not accepted for a text field.
 * - A select accepts an option VALUE exactly (no case folding, no trimming). A missing select takes its default.
 * - Control characters are rejected (a NUL character cannot be stored by Postgres and would make the insert fail).
 *   Short text must be a single line. Long text may have tabs and line breaks.
 * - All problems are reported at once, in the shared error shape. The error never repeats the value that was sent.
 *
 * Returns a new object with only the known fields that have a value, in schema order.
 */

const MAX_UNKNOWN_KEYS_REPORTED = 20;
const MAX_KEY_SHOWN = 40;

// C0 controls and DEL, except tab, line feed and carriage return.
const FORBIDDEN_CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const LINE_BREAK_OR_TAB = /[\n\r\t]/;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== "object" || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

export const hasForbiddenControlCharacters = (s: string): boolean => FORBIDDEN_CONTROL.test(s);

export const countCharacters = (s: string): number => {
  let n = 0;
  for (let i = 0; i < s.length; n++) i += (s.codePointAt(i) ?? 0) > 0xffff ? 2 : 1; // a code point above 0xFFFF takes two UTF-16 units, so an emoji counts once
  return n;
};

export function validateExtra(fields: readonly FieldDef[], input: unknown, options: { path?: string } = {}): Record<string, string> {
  const path = options.path ?? "extra";
  const errors: FieldErrors = {};
  const add = (key: string, message: string) => (errors[key] ??= []).push(message);
  const fail = () => {
    throw new AppError("VALIDATION", "Some fields are not valid.", { fields: errors });
  };

  if (input !== undefined && input !== null && !isPlainObject(input)) {
    add(path, "must be an object");
    fail();
  }
  const source = (input ?? {}) as Record<string, unknown>;

  const out: Record<string, string> = {};

  for (const field of fields) {
    const where = `${path}.${field.key}`;
    // Own properties only: an inherited name such as "constructor" must not count as a value.
    const raw = Object.hasOwn(source, field.key) ? source[field.key] : undefined;

    switch (field.type) {
      case "text":
      case "textarea": {
        if (raw === undefined || raw === null) {
          if (field.required) add(where, "is required");
          break;
        }
        if (typeof raw !== "string") {
          add(where, "must be text");
          break;
        }
        const value = raw.trim();
        if (value === "") {
          if (field.required) add(where, "is required");
          break;
        }
        if (FORBIDDEN_CONTROL.test(value)) {
          add(where, "contains characters that are not allowed");
          break;
        }
        if (field.type === "text" && LINE_BREAK_OR_TAB.test(value)) {
          add(where, "must be a single line");
          break;
        }
        // A character is at most 2 UTF-16 units, so more than 2x the limit is too long without counting.
        if (value.length > field.maxLength * 2 || countCharacters(value) > field.maxLength) {
          add(where, `must be at most ${field.maxLength} characters`);
          break;
        }
        out[field.key] = value;
        break;
      }

      case "select": {
        const values = field.options.map((o) => o.value);
        if (raw === undefined || raw === null || raw === "") {
          if (field.defaultValue !== undefined) out[field.key] = field.defaultValue;
          else if (field.required) add(where, "is required");
          break;
        }
        if (typeof raw !== "string" || !values.includes(raw)) {
          add(where, `must be one of: ${values.join(", ")}`);
          break;
        }
        out[field.key] = raw;
        break;
      }

      default: {
        const unreachable: never = field; // the compiler fails here when a new field type has no rule
        throw new Error(`Unknown field type: ${JSON.stringify(unreachable)}`);
      }
    }
  }

  const known = new Set(fields.map((f) => f.key));
  const unknown = Object.keys(source).filter((key) => !known.has(key));
  for (const key of unknown.slice(0, MAX_UNKNOWN_KEYS_REPORTED)) {
    const shown = key.length > MAX_KEY_SHOWN ? `${key.slice(0, MAX_KEY_SHOWN)}…` : key;
    add(`${path}.${shown}`, "is not a field of this request type");
  }
  if (unknown.length > MAX_UNKNOWN_KEYS_REPORTED) add(path, `has ${unknown.length - MAX_UNKNOWN_KEYS_REPORTED} more unknown fields`);

  if (Object.keys(errors).length > 0) fail();
  return out;
}
