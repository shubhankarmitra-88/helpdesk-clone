import type { Priority, TicketStatus } from "@/generated/prisma/client";
import { countCharacters, hasForbiddenControlCharacters } from "@/features/catalog/server/validate";
import { FieldErrorCollector } from "@/shared/server/errors";
import { decodeCursor, type Cursor } from "@/features/tickets/server/cursor";
import { PRIORITIES } from "@/features/tickets/server/input";
import { TICKET_STATUSES } from "@/features/tickets/server/workflow/status";

/**
 * The query string of "list my tickets": ?status=&category=&priority=&q=&limit=&cursor=
 * Strict on purpose: an unknown name, a repeated name or a bad value is refused, so a typo can never silently show
 * everything. All problems are reported at once.
 */
export const DEFAULT_LIMIT = 20;
export const MAX_LIMIT = 50;
export const MAX_SEARCH_LENGTH = 100;
const MAX_UNKNOWN_REPORTED = 20;
const LIST_PARAMS = ["status", "category", "priority", "q", "limit", "cursor"] as const;
const INBOX_PARAMS = ["category", "priority", "limit", "cursor"] as const;

export type ListQuery = { status?: TicketStatus; categoryKey?: string; priority?: Priority; /** part of the title or of the ticket number */ search?: string; limit: number; cursor?: Cursor };

function parseQuery(params: URLSearchParams, accepted: readonly string[]): ListQuery {
  const known = new Set(accepted);
  const errors = new FieldErrorCollector();
  const add = (field: string, message: string) => errors.add(field, message);
  const query: ListQuery = { limit: DEFAULT_LIMIT };

  const names = [...new Set(params.keys())];
  const unknown = names.filter((n) => !known.has(n));
  for (const name of unknown.slice(0, MAX_UNKNOWN_REPORTED)) add(name.length > 40 ? `${name.slice(0, 40)}…` : name, "is not a filter");
  if (unknown.length > MAX_UNKNOWN_REPORTED) add("query", `has ${unknown.length - MAX_UNKNOWN_REPORTED} more unknown parameters`);

  const single = (name: string): string | undefined => {
    const all = params.getAll(name);
    if (all.length === 0) return undefined;
    if (all.length > 1) return add(name, "can be given only once"), undefined;
    return all[0];
  };

  const status = known.has("status") ? single("status") : undefined;
  if (status !== undefined) {
    if ((TICKET_STATUSES as readonly string[]).includes(status)) query.status = status as TicketStatus;
    else add("status", `must be one of: ${TICKET_STATUSES.join(", ")}`);
  }

  const category = single("category");
  if (category !== undefined) {
    if (/^[a-z][a-z0-9-]{0,39}$/.test(category)) query.categoryKey = category;
    else add("category", "is not a valid request type key");
  }

  const priority = single("priority");
  if (priority !== undefined) {
    if ((PRIORITIES as readonly string[]).includes(priority)) query.priority = priority as Priority;
    else add("priority", `must be one of: ${PRIORITIES.join(", ")}`);
  }

  const search = known.has("q") ? single("q") : undefined;
  if (search !== undefined) {
    const text = search.trim();
    if (text === "" || countCharacters(text) > MAX_SEARCH_LENGTH) add("q", `must be 1 to ${MAX_SEARCH_LENGTH} characters`);
    else if (hasForbiddenControlCharacters(text) || /[\n\r\t]/.test(text)) add("q", "contains characters that are not allowed");
    else query.search = text;
  }

  const limit = single("limit");
  if (limit !== undefined) {
    const n = /^[1-9][0-9]{0,2}$/.test(limit) ? Number(limit) : NaN;
    if (n >= 1 && n <= MAX_LIMIT) query.limit = n;
    else add("limit", `must be a whole number from 1 to ${MAX_LIMIT}`);
  }

  const cursor = single("cursor");
  if (cursor !== undefined) {
    try {
      query.cursor = decodeCursor(cursor);
    } catch {
      add("cursor", "is not valid");
    }
  }

  errors.throwIfAny();
  return query;
}

/** "My requests": ?status=&category=&priority=&q=&limit=&cursor= */
export function parseListQuery(params: URLSearchParams): ListQuery {
  return parseQuery(params, LIST_PARAMS);
}

/** The approver's inbox: the same, without a status (it always means "waiting for my approval"). */
export function parseInboxQuery(params: URLSearchParams): ListQuery {
  return parseQuery(params, INBOX_PARAMS);
}
