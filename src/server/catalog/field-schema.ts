import { z } from "zod";

/**
 * The description of the extra fields of one category (stored as JSON in Category.fieldSchema).
 * It is data, so an admin can add a category without a deploy. This file checks that the description is sane.
 * Step C2 uses it to validate the values of a ticket.
 *
 * The limits come from the reference site: short text 120 characters, long text 9900.
 */

const key = z.string().regex(/^[a-z][A-Za-z0-9]{0,39}$/, "must start with a lowercase letter, then letters and digits only (40 at most)");
const label = z.string().trim().min(1, "must not be empty").max(60, "must be 60 characters or fewer");
const required = z.boolean();
const maxLength = z.number().int("must be a whole number").min(1, "must be at least 1").max(9900, "must be 9900 or less");
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be a lowercase slug such as read-only");

function textField<T extends "text" | "textarea">(type: T) {
  return z.strictObject({ key, label, type: z.literal(type), required, maxLength, placeholder: z.string().max(120).optional() });
}

const selectField = z
  .strictObject({
    key,
    label,
    type: z.literal("select"),
    required,
    options: z.array(z.strictObject({ value: slug, label })).min(1, "needs at least one option").max(50, "50 options at most"),
    defaultValue: z.string().optional(),
  })
  .superRefine((field, ctx) => {
    const values = field.options.map((o) => o.value);
    if (new Set(values).size !== values.length) ctx.addIssue({ code: "custom", path: ["options"], message: "Duplicate option value" });
    if (field.defaultValue !== undefined && !values.includes(field.defaultValue)) {
      ctx.addIssue({ code: "custom", path: ["defaultValue"], message: "must be one of the options" });
    }
  });

const fieldDef = z.discriminatedUnion("type", [textField("text"), textField("textarea"), selectField]);

const fieldSchema = z
  .array(fieldDef)
  .max(20, "20 fields at most")
  .superRefine((fields, ctx) => {
    const seen = new Set<string>();
    fields.forEach((f, i) => {
      if (seen.has(f.key)) ctx.addIssue({ code: "custom", path: [i, "key"], message: `Duplicate key "${f.key}"` });
      seen.add(f.key);
    });
  });

export type FieldDef = z.infer<typeof fieldDef>;

export class FieldSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FieldSchemaError";
  }
}

const formatPath = (path: PropertyKey[]) => path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`)).join("") || "(root)";

/** Checks a field description and returns it typed. The error lists where each problem is, never the bad values. */
export function parseFieldSchema(input: unknown): FieldDef[] {
  const result = fieldSchema.safeParse(input);
  if (result.success) return result.data;
  throw new FieldSchemaError(`Invalid field schema:\n${result.error.issues.map((i) => ` - ${formatPath(i.path)}: ${i.message}`).join("\n")}`);
}
