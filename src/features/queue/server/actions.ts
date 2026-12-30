import type { PrismaClient } from "@/generated/prisma/client";
import type { PolicyUser } from "@/shared/auth/policy";
import { AppError, FieldErrorCollector } from "@/shared/server/errors";
import type { TicketDto } from "@/features/tickets/server/dto";
import { loadTicketDto } from "@/features/tickets/server/service";
import { applyTransition } from "@/features/tickets/server/workflow/apply";

const CODE = /^TN-\d{6,}$/;

// The status a person asks for, and the event of the state machine that leads to it. A Map has no inherited names.
const EVENT_FOR = new Map([
  ["BEING_WORKED_ON", "start"],
  ["RESOLVED", "resolve"],
  ["DONE", "close"],
] as const);

function checkBody(code: string, body: Record<string, unknown>, allowed: string[], errors: FieldErrorCollector): number | undefined {
  if (!CODE.test(code)) throw new AppError("NOT_FOUND", "Ticket not found");
  for (const key of Object.keys(body).filter((k) => !allowed.includes(k)).slice(0, 20)) errors.add(key.slice(0, 40), "is not a field of this request");
  const v = body.expectedVersion;
  if (v === undefined) return undefined;
  if (typeof v === "number" && Number.isInteger(v) && v >= 1) return v;
  errors.add("expectedVersion", "must be a whole number from 1");
  return undefined;
}

/** Without assigneeId: I pick the request up. With it: a lead gives the request to that person. */
export async function assignTicket(db: PrismaClient, actor: PolicyUser, code: string, body: Record<string, unknown>): Promise<TicketDto> {
  const errors = new FieldErrorCollector();
  const expectedVersion = checkBody(code, body, ["assigneeId", "expectedVersion"], errors);
  const { assigneeId } = body;
  if (assigneeId !== undefined && (typeof assigneeId !== "string" || assigneeId === "")) errors.add("assigneeId", "must be text");
  errors.throwIfAny();
  const event = typeof assigneeId === "string" ? ({ type: "reassign", assigneeId } as const) : ({ type: "assign" } as const);
  await applyTransition(db, code, event, actor, { expectedVersion });
  return loadTicketDto(db, code);
}

/** Body: { status: "BEING_WORKED_ON" | "RESOLVED" | "DONE", expectedVersion? } */
export async function changeStatus(db: PrismaClient, actor: PolicyUser, code: string, body: Record<string, unknown>): Promise<TicketDto> {
  const errors = new FieldErrorCollector();
  const expectedVersion = checkBody(code, body, ["status", "expectedVersion"], errors);
  const type = EVENT_FOR.get(body.status as never);
  if (!type) errors.add("status", `must be one of: ${[...EVENT_FOR.keys()].join(", ")}`);
  errors.throwIfAny();
  await applyTransition(db, code, { type: type! }, actor, { expectedVersion });
  return loadTicketDto(db, code);
}
