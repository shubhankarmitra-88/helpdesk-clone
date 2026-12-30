/**
 * Text for the inside of a LIKE or ILIKE pattern. In such a pattern `%` means "anything" and `_` means "one character",
 * and Prisma's `contains` does NOT escape them. Without this, a search for "%" would match every ticket.
 * The backslash is escaped first (it is the escape character of PostgreSQL's LIKE), so an escape cannot be forged.
 */
export const escapeLike = (text: string): string => text.replace(/[\\%_]/g, "\\$&");

/**
 * The ONE safe way to search for text in a query: `{ title: ilike(text) }`.
 * ESLint bans a raw `contains`, `startsWith` and `endsWith` everywhere else (eslint.config.mjs).
 */
export const ilike = (text: string) => ({ contains: escapeLike(text), mode: "insensitive" as const });
