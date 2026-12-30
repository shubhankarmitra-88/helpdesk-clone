import type { FieldDef } from "@/features/catalog/server/field-schema";

/**
 * The state and the sending of the "new request" form. No React here, so it is tested directly.
 * The server is the only judge of the values: the form shows the field errors that the API returns.
 */

export const PRIORITY_CHOICES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type PriorityChoice = (typeof PRIORITY_CHOICES)[number];

export type FormCategory = {
  key: string;
  name: string;
  icon: string;
  needsApproval: boolean;
  subCategories: { key: string; name: string }[];
  fields: FieldDef[];
};

export type Draft = {
  categoryKey: string;
  subCategoryKey: string;
  title: string;
  description: string;
  priority: PriorityChoice;
  extra: Record<string, string>;
};

export const emptyDraft = (): Draft => ({ categoryKey: "", subCategoryKey: "", title: "", description: "", priority: "MEDIUM", extra: {} });

/** True when the person has changed something that would be lost. */
export function isDirty(d: Draft): boolean {
  return Boolean(d.categoryKey || d.subCategoryKey || d.title || d.description || d.priority !== "MEDIUM" || Object.values(d.extra).some(Boolean));
}

/** The sub-category and the extra fields belong to a category, so they go when the category changes. */
export function selectCategory(d: Draft, categoryKey: string): Draft {
  return d.categoryKey === categoryKey ? d : { ...d, categoryKey, subCategoryKey: "", extra: {} };
}

/** What a field shows: the typed value, or else the default of a select. */
export const fieldValue = (field: FieldDef, extra: Draft["extra"]): string =>
  extra[field.key] ?? (field.type === "select" ? (field.defaultValue ?? "") : "");

/** The body of POST /api/tickets. Only the fields of the chosen category are sent. */
export function toRequestBody(d: Draft, category: FormCategory | undefined): Record<string, unknown> {
  const extra = category && Object.fromEntries(category.fields.map((f) => [f.key, fieldValue(f, d.extra)]).filter(([, value]) => value !== ""));
  return {
    ...(d.categoryKey ? { categoryKey: d.categoryKey } : {}),
    ...(d.subCategoryKey ? { subCategoryKey: d.subCategoryKey } : {}),
    title: d.title,
    description: d.description,
    priority: d.priority,
    ...(extra && Object.keys(extra).length > 0 ? { extra } : {}),
  };
}

/** A random id for one request. getRandomValues also works on plain http, where randomUUID does not exist. */
export const newKey = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export type SendResult =
  | { kind: "created"; code: string }
  | { kind: "invalid"; fields: Record<string, string[]>; message: string }
  | { kind: "error"; message: string }
  | { kind: "busy" };

const NOT_SENT = "The request was not sent. Check your connection and try again.";

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Sends one request at a time (a double click does nothing). A repeat of the same body after a failure keeps the
 * same Idempotency-Key, so a request whose answer was lost does not become a second ticket.
 */
export function createSender(fetcher: Fetcher = (url, init) => fetch(url, init)) {
  let busy = false;
  let last: { body: string; key: string } | null = null;

  return async (request: Record<string, unknown>): Promise<SendResult> => {
    if (busy) return { kind: "busy" };
    busy = true;
    const body = JSON.stringify(request);
    if (last?.body !== body) last = { body, key: newKey() };
    try {
      const response = await fetcher("/api/tickets", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": last.key }, body });
      const data = (await response.json()) as { ticket?: { code?: unknown }; error?: { message?: unknown; fields?: Record<string, string[]> } };
      if (response.ok && typeof data.ticket?.code === "string") {
        last = null;
        return { kind: "created", code: data.ticket.code };
      }
      const message = data.error?.message;
      if (typeof message !== "string") return { kind: "error", message: NOT_SENT };
      return data.error?.fields ? { kind: "invalid", fields: data.error.fields, message } : { kind: "error", message };
    } catch {
      return { kind: "error", message: NOT_SENT };
    } finally {
      busy = false;
    }
  };
}

/** The ticket number in the address after a new request (`/?created=TN-000001`). Anything else is ignored. */
export function readCreatedCode(value: unknown): string | null {
  return typeof value === "string" && /^TN-\d{6,}$/.test(value) ? value : null;
}
