import type { Priority } from "@/generated/prisma/client";
import type { FieldDef } from "@/features/catalog/server/field-schema";
import { countCharacters, hasForbiddenControlCharacters, validateExtra } from "@/features/catalog/server/validate";
import { AppError, FieldErrorCollector } from "@/shared/server/errors";

/**
 * Checks the body of "create a ticket" and turns it into what the service needs. Pure: no database.
 * All problems are reported at once, in the shared 400 error shape, and never repeat what was sent.
 *
 * Body: { categoryKey, subCategoryKey?, title, description, priority?, extra? }
 * Only these keys are allowed. What only the server decides (status, approver, group, code, version, ...) cannot be set.
 */

export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const satisfies readonly Priority[];

export const TITLE_MAX = 200; // same limits as the database (see migration add_tickets)
export const DESCRIPTION_MAX = 9900;
const MAX_UNKNOWN_KEYS_REPORTED = 20;
const ALLOWED_KEYS = new Set(["categoryKey", "subCategoryKey", "title", "description", "priority", "extra"]);

/** A category as the create step needs it: only active ones, with their active sub-categories. */
export type CategoryChoice = {
  id: string;
  key: string;
  needsApproval: boolean;
  groupId: string;
  fields: FieldDef[];
  subCategories: { id: string; key: string }[];
};

export type ValidTicketInput = {
  category: CategoryChoice;
  subCategoryId: string | null;
  title: string;
  description: string;
  priority: Priority;
  extra: Record<string, string>;
};

const missing = (v: unknown) => v === undefined || v === null;

/** Text: trimmed, required, limited, no control characters. Single line unless `multiline`. */
function readText(errors: FieldErrorCollector, field: string, raw: unknown, max: number, multiline: boolean): string {
  const add = (message: string) => (errors.add(field, message), "");
  if (missing(raw)) return add("is required");
  if (typeof raw !== "string") return add("must be text");
  const value = raw.trim();
  if (value === "") return add("is required");
  if (hasForbiddenControlCharacters(value)) return add("contains characters that are not allowed");
  if (!multiline && /[\n\r\t]/.test(value)) return add("must be a single line");
  if (value.length > max * 2 || countCharacters(value) > max) return add(`must be at most ${max} characters`);
  return value;
}

export function validateCreateInput(body: Record<string, unknown>, categories: readonly CategoryChoice[]): ValidTicketInput {
  const errors = new FieldErrorCollector();
  const add = (field: string, message: string) => errors.add(field, message);
  const own = (key: string) => (Object.hasOwn(body, key) ? body[key] : undefined);

  const text = (field: string, max: number, multiline: boolean) => readText(errors, field, own(field), max, multiline);

  // --- category and sub-category
  let category: CategoryChoice | undefined;
  const categoryKey = own("categoryKey");
  if (missing(categoryKey) || categoryKey === "") add("categoryKey", "is required");
  else if (typeof categoryKey !== "string" || categoryKey.trim() === "") add("categoryKey", typeof categoryKey === "string" ? "is required" : "must be text");
  else {
    category = categories.find((c) => c.key === categoryKey);
    if (!category) add("categoryKey", "is not a request type");
  }

  let subCategoryId: string | null = null;
  if (category) {
    const sub = own("subCategoryKey");
    if (category.subCategories.length > 0) {
      if (missing(sub) || sub === "") add("subCategoryKey", "is required");
      else if (typeof sub !== "string") add("subCategoryKey", "must be text");
      else {
        const found = category.subCategories.find((s) => s.key === sub);
        if (found) subCategoryId = found.id;
        else add("subCategoryKey", "is not a sub-category of this request type");
      }
    } else if (!missing(sub)) {
      add("subCategoryKey", "this request type has no sub-categories");
    }
  }

  const title = text("title", TITLE_MAX, false);
  const description = text("description", DESCRIPTION_MAX, true);

  // --- priority
  let priority: Priority = "MEDIUM";
  const rawPriority = own("priority");
  if (!missing(rawPriority)) {
    if (typeof rawPriority === "string" && (PRIORITIES as readonly string[]).includes(rawPriority)) priority = rawPriority as Priority;
    else add("priority", `must be one of: ${PRIORITIES.join(", ")}`);
  }

  // --- extra fields (their rules come from the category, so they are skipped when the category is unknown)
  let extra: Record<string, string> = {};
  if (category) {
    try {
      extra = validateExtra(category.fields, own("extra"), { path: "extra" });
    } catch (e) {
      if (!(e instanceof AppError) || !e.fields) throw e;
      for (const [field, messages] of Object.entries(e.fields)) for (const m of messages) add(field, m);
    }
  }

  // --- keys that are not part of the request (including those only the server may set)
  const unknown = Object.keys(body).filter((k) => !ALLOWED_KEYS.has(k));
  for (const key of unknown.slice(0, MAX_UNKNOWN_KEYS_REPORTED)) add(key.length > 40 ? `${key.slice(0, 40)}…` : key, "is not a field of this request");
  if (unknown.length > MAX_UNKNOWN_KEYS_REPORTED) add("body", `has ${unknown.length - MAX_UNKNOWN_KEYS_REPORTED} more unknown fields`);

  errors.throwIfAny();
  if (!category) throw new Error("unreachable: a missing category is always reported above");
  return { category, subCategoryId, title, description, priority, extra };
}

const EDIT_KEYS = new Set(["title", "description", "extra", "expectedVersion"]);

/** Body of an edit: { title, description, extra?, expectedVersion? }. The type and the priority cannot be changed. */
export function validateEditInput(body: Record<string, unknown>, fields: FieldDef[]) {
  const errors = new FieldErrorCollector();
  const own = (key: string) => (Object.hasOwn(body, key) ? body[key] : undefined);
  const title = readText(errors, "title", own("title"), TITLE_MAX, false);
  const description = readText(errors, "description", own("description"), DESCRIPTION_MAX, true);

  let extra: Record<string, string> = {};
  try {
    extra = validateExtra(fields, own("extra"), { path: "extra" });
  } catch (e) {
    if (!(e instanceof AppError) || !e.fields) throw e;
    for (const [field, messages] of Object.entries(e.fields)) for (const m of messages) errors.add(field, m);
  }

  const unknown = Object.keys(body).filter((k) => !EDIT_KEYS.has(k));
  for (const key of unknown.slice(0, MAX_UNKNOWN_KEYS_REPORTED)) errors.add(key.length > 40 ? `${key.slice(0, 40)}…` : key, "is not a field that can be changed");

  errors.throwIfAny();
  return { title, description, extra };
}
