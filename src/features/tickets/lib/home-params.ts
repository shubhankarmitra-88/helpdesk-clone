import { countCharacters, hasForbiddenControlCharacters } from "@/features/catalog/server/validate";
import { PRIORITIES } from "@/features/tickets/server/input";
import { MAX_SEARCH_LENGTH } from "@/features/tickets/server/query";
import { TICKET_STATUSES, type TicketStatus } from "@/features/tickets/server/workflow/status";

/**
 * The web address of the home page IS its state: /?status=&category=&priority=&q=&cursor=&trail=
 * - filters: status, category (the key of a request type), priority, q (search text)
 * - paging: the list API pages with a cursor, so a page number and a "previous" link need help.
 *   `cursor` fetches the current page. `trail` holds the cursors of the pages before it (from page 2 on), joined with dots.
 *   Page 1 has no cursor. Page 2 has a cursor and no trail. Page 3 has a cursor and a trail of one. And so on.
 *   Back and forward in the browser work, and a page can be bookmarked.
 * Reading the address never throws: a value that is not valid is dropped (someone may have edited the address by hand).
 * The list API itself stays strict.
 */
export const PAGE_SIZE = 20;

type Priority = (typeof PRIORITIES)[number];
export type HomeFilters = { status?: TicketStatus; category?: string; priority?: Priority; search?: string };
export type HomeState = { filters: HomeFilters; cursor?: string; trail: string[] };

type Raw = Record<string, string | string[] | undefined>;

const CURSOR = /^[A-Za-z0-9_-]{1,400}$/;
const CATEGORY = /^[a-z][a-z0-9-]{0,39}$/;
const MAX_TRAIL = 50;

/** The first value of a name (a name can be repeated), or "" when it is not there. Names that are only inherited do not count. */
function first(raw: Raw, name: string): string {
  if (!Object.hasOwn(raw, name)) return "";
  const value = raw[name];
  const one = Array.isArray(value) ? value[0] : value;
  return typeof one === "string" ? one : "";
}

export function parseHomeParams(raw: Raw): HomeState {
  const filters: HomeFilters = {};

  const status = first(raw, "status");
  if ((TICKET_STATUSES as readonly string[]).includes(status)) filters.status = status as TicketStatus;

  const category = first(raw, "category");
  if (CATEGORY.test(category)) filters.category = category;

  const priority = first(raw, "priority");
  if ((PRIORITIES as readonly string[]).includes(priority)) filters.priority = priority as Priority;

  const search = first(raw, "q").trim();
  if (search !== "" && countCharacters(search) <= MAX_SEARCH_LENGTH && !hasForbiddenControlCharacters(search) && !/[\n\r\t]/.test(search)) filters.search = search;

  const cursor = first(raw, "cursor");
  if (!CURSOR.test(cursor)) return { filters, trail: [] }; // a trail without a cursor means nothing

  const parts = first(raw, "trail").split(".");
  const trail = parts.length <= MAX_TRAIL && parts.every((part) => CURSOR.test(part)) ? parts : [];
  return { filters, cursor, trail };
}

/** A link to the home page in this state. Names come in a fixed order, and what is not set is left out. */
export function homeHref({ filters, cursor, trail }: HomeState): string {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.search) params.set("q", filters.search);
  if (cursor) params.set("cursor", cursor);
  if (cursor && trail.length > 0) params.set("trail", trail.join("."));
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

/** The page after this one, given the `nextCursor` that the API sent. */
export function nextPage(state: HomeState, nextCursor: string): HomeState {
  return { filters: state.filters, cursor: nextCursor, trail: state.cursor ? [...state.trail, state.cursor] : state.trail };
}

/** The page before this one, or null on page 1. */
export function previousPage(state: HomeState): HomeState | null {
  if (!state.cursor) return null;
  if (state.trail.length === 0) return { filters: state.filters, trail: [] };
  return { filters: state.filters, cursor: state.trail[state.trail.length - 1], trail: state.trail.slice(0, -1) };
}

export const pageNumber = (state: HomeState): number => (state.cursor ? state.trail.length + 2 : 1);

/** "Showing from-to of total". A page with no rows (the address points past the end) is 0 to 0. */
export function pageRange(page: number, count: number, total: number): { from: number; to: number; total: number } {
  if (count === 0) return { from: 0, to: 0, total };
  const from = (page - 1) * PAGE_SIZE + 1;
  return { from, to: from + count - 1, total };
}

/** The state as the query string of the list service. */
export function toListQuery({ filters, cursor }: HomeState): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.category) params.set("category", filters.category);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.search) params.set("q", filters.search);
  params.set("limit", String(PAGE_SIZE));
  if (cursor) params.set("cursor", cursor);
  return params;
}

/**
 * The filter form as a clean address: what is set is kept (checked like any address), what is empty is dropped, and the page is
 * reset to page 1 (a new filter starts again). A form can also hold files; only text counts.
 */
export function formToHref(values: Record<string, FormDataEntryValue | undefined>): string {
  const raw: Raw = {};
  for (const [name, value] of Object.entries(values)) if (typeof value === "string") raw[name] = value;
  return homeHref({ filters: parseHomeParams(raw).filters, trail: [] });
}
