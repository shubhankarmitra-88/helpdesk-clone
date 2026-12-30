import type { PrismaClient } from "@/generated/prisma/client";
import { parseDecisionBody } from "@/features/approvals/server/input";
import type { PolicyUser } from "@/shared/auth/policy";
import { parseFieldSchema } from "@/features/catalog/server/field-schema";
import { AppError } from "@/shared/server/errors";
import type { TicketDto } from "@/features/tickets/server/dto";
import { validateEditInput } from "@/features/tickets/server/input";
import { loadTicketDto } from "@/features/tickets/server/service";
import { applyTransition } from "@/features/tickets/server/workflow/apply";

const CODE = /^TN-\d{6,}$/;
const notFound = () => new AppError("NOT_FOUND", "Ticket not found");

/** The requester changes title, description and extra fields. The state machine decides who and when. */
export async function editTicket(db: PrismaClient, actor: PolicyUser, code: string, body: Record<string, unknown>): Promise<TicketDto> {
  if (!CODE.test(code)) throw notFound();
  const row = await db.ticket.findUnique({ where: { code }, select: { version: true, category: { select: { fieldSchema: true } } } });
  if (!row) throw notFound();

  const version = body.expectedVersion;
  if (version !== undefined && !(typeof version === "number" && Number.isInteger(version) && version >= 1)) {
    throw new AppError("VALIDATION", "Some fields are not valid.", { fields: { expectedVersion: ["must be a whole number from 1"] } });
  }
  // `read` runs inside the state machine, after it has accepted the person and the status.
  const read = () => validateEditInput(body, parseFieldSchema(row.category.fieldSchema));
  await applyTransition(db, code, { type: "edit", read }, actor, { expectedVersion: version });
  return loadTicketDto(db, code);
}

/** The requester takes the request back. Body: { expectedVersion? } */
export async function withdrawTicket(db: PrismaClient, actor: PolicyUser, code: string, body: Record<string, unknown>): Promise<TicketDto> {
  if (!CODE.test(code)) throw notFound();
  // The same body as an approval: only the version that the page showed.
  const { expectedVersion } = parseDecisionBody("approve", body);
  await applyTransition(db, code, { type: "withdraw" }, actor, { expectedVersion });
  return loadTicketDto(db, code);
}
