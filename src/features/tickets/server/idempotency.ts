import { AppError } from "@/shared/server/errors";

// The same shape as the CHECK in the database (migration add_ticket_idempotency_key).
const KEY = /^[A-Za-z0-9_.:-]{1,128}$/;

/**
 * The optional Idempotency-Key request header: a client-made id for one logical request, so a repeated request
 * (a double click, a retry after a timeout) does not create a second ticket. No header means no key.
 */
export function parseIdempotencyKey(header: string | null | undefined): string | null {
  if (header === null || header === undefined) return null;
  if (!KEY.test(header)) {
    throw new AppError("VALIDATION", "Some fields are not valid.", { fields: { "Idempotency-Key": ["must be 1 to 128 characters: letters, digits, _ . : -"] } });
  }
  return header;
}
