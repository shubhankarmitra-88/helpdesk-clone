import { handleAuthed } from "@/shared/auth/route";
import { readJsonObject } from "@/shared/server/body";
import { getDb } from "@/shared/server/db";
import { json } from "@/shared/server/http";
import { parseListQuery } from "@/features/tickets/server/query";
import { createTicket, listTickets } from "@/features/tickets/server/service";

const NO_STORE = { "cache-control": "no-store" };

/**
 * Raise a request. Body: { categoryKey, subCategoryKey?, title, description, priority?, extra? }.
 * Optional header Idempotency-Key: a repeated request returns the same ticket (200 and Idempotent-Replay: true).
 * 201 with the ticket and its address when it is new.
 */
export const POST = handleAuthed(
  async ({ request, user }) => {
    const body = await readJsonObject(request); // 415, 413 or 400 before anything else happens
    const { ticket, created } = await createTicket(getDb(), user, body, { idempotencyKey: request.headers.get("idempotency-key") });
    return json(
      { ticket },
      { status: created ? 201 : 200, headers: { ...NO_STORE, location: `/api/tickets/${ticket.code}`, ...(created ? {} : { "idempotent-replay": "true" }) } },
    );
  },
  { can: "ticket:create" },
);

/**
 * My requests, newest first. Query: status, category, priority, q (part of the title or of the ticket number), limit (1-50, default 20), cursor.
 * The answer has `total`: all my requests that match the filters and the search.
 */
export const GET = handleAuthed(
  async ({ request, user }) => {
    const query = parseListQuery(new URL(request.url).searchParams);
    return json(await listTickets(getDb(), user, query), { headers: NO_STORE });
  },
  { can: "ticket:create" },
);
