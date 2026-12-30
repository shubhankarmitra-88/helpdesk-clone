import { notify } from "@/features/notifications/server/notify";
import { isDeepStrictEqual } from "node:util";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { assertCan, type PolicyTicket, type PolicyUser } from "@/shared/auth/policy";
import { parseFieldSchema } from "@/features/catalog/server/field-schema";
import { AppError } from "@/shared/server/errors";
import { getLogger } from "@/shared/server/log";
import { pickApprover } from "@/features/tickets/server/approver";
import { encodeCursor } from "@/features/tickets/server/cursor";
import { toTicketDto, toTicketSummary, type TicketDto, type TicketSummaryDto } from "@/features/tickets/server/dto";
import { parseIdempotencyKey } from "@/features/tickets/server/idempotency";
import { ilike } from "@/features/tickets/server/like";
import { validateCreateInput, type CategoryChoice, type ValidTicketInput } from "@/features/tickets/server/input";
import type { ListQuery } from "@/features/tickets/server/query";
import { foldStats, type TicketStats } from "@/features/tickets/server/stats";
import { initialState } from "@/features/tickets/server/workflow/transitions";

// What the DTOs read: names of the people and the category, never their ids.
const WITH_NAMES = {
  category: { select: { key: true, name: true } },
  subCategory: { select: { key: true, name: true } },
  requester: { select: { name: true } },
  approver: { select: { name: true } },
  assignee: { select: { name: true } },
  group: { select: { name: true } },
} satisfies Prisma.TicketInclude;

const CODE = /^TN-\d{6,}$/;
const isUniqueViolation = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";

/** The active category with this key (and its active sub-categories), or none. A damaged field schema makes it unavailable. */
async function loadCategory(db: PrismaClient, key: string): Promise<CategoryChoice[]> {
  const row = await db.category.findFirst({ where: { key, active: true }, include: { subCategories: { where: { active: true }, select: { id: true, key: true } } } });
  if (!row) return [];
  try {
    return [{ id: row.id, key: row.key, needsApproval: row.needsApproval, groupId: row.groupId, fields: parseFieldSchema(row.fieldSchema), subCategories: row.subCategories }];
  } catch (err) {
    getLogger().error({ category: row.key, err }, "tickets: invalid field schema, request type unavailable");
    throw new AppError("UNAVAILABLE", "This request type is temporarily unavailable. Try again later or contact an administrator.");
  }
}

const policyUser = (u: { id: string; roles: PolicyUser["roles"]; groupId: string | null; active: boolean }): PolicyUser => ({ id: u.id, roles: u.roles, groupId: u.groupId, active: u.active });

/** The requester's manager, and the lead of the category's group: the two people who could approve. */
async function findApprover(db: PrismaClient, requesterId: string, category: CategoryChoice) {
  if (!category.needsApproval) return pickApprover({ needsApproval: false, requesterId, manager: null, groupLead: null });
  const [requester, group] = await Promise.all([
    db.user.findUnique({ where: { id: requesterId }, include: { manager: true } }),
    db.group.findUnique({ where: { id: category.groupId }, include: { lead: true } }),
  ]);
  return pickApprover({
    needsApproval: true,
    requesterId,
    manager: requester?.manager ? policyUser(requester.manager) : null,
    groupLead: group?.lead ? policyUser(group.lead) : null,
  });
}

type StoredTicket = Prisma.TicketGetPayload<{ include: typeof WITH_NAMES }>;

const findByKey = (db: PrismaClient, requesterId: string, idempotencyKey: string) =>
  db.ticket.findUnique({ where: { requesterId_idempotencyKey: { requesterId, idempotencyKey } }, include: WITH_NAMES });

/** The same key was used before. The same request gets the same ticket; a different one is a conflict. */
function replay(existing: StoredTicket, input: ValidTicketInput): { ticket: TicketDto; created: false } {
  const same =
    existing.categoryId === input.category.id &&
    existing.subCategoryId === input.subCategoryId &&
    existing.title === input.title &&
    existing.description === input.description &&
    existing.priority === input.priority &&
    isDeepStrictEqual(existing.extra, input.extra);
  if (!same) throw new AppError("IDEMPOTENCY_CONFLICT", "This Idempotency-Key was already used for a different request.");
  return { ticket: toTicketDto(existing), created: false };
}

/**
 * Creates a ticket for `actor`. All in one transaction: the ticket and the CREATED line of its history.
 * - Input is checked first (all problems at once). Nothing is written for a bad request.
 * - The approver (manager, or the group lead as a fallback) and the group are copied onto the ticket now.
 * - With an Idempotency-Key, a repeated request returns the same ticket (created: false).
 */
export async function createTicket(
  db: PrismaClient,
  actor: PolicyUser,
  body: Record<string, unknown>,
  options: { idempotencyKey?: string | null; now?: Date } = {},
): Promise<{ ticket: TicketDto; created: boolean }> {
  assertCan(actor, "ticket:create");
  const idempotencyKey = parseIdempotencyKey(options.idempotencyKey);
  const now = options.now ?? new Date();

  const categoryKey = Object.hasOwn(body, "categoryKey") && typeof body.categoryKey === "string" ? body.categoryKey : "";
  const input = validateCreateInput(body, categoryKey ? await loadCategory(db, categoryKey) : []);

  if (idempotencyKey) {
    const existing = await findByKey(db, actor.id, idempotencyKey);
    if (existing) return replay(existing, input);
  }

  const approver = await findApprover(db, actor.id, input.category);
  const state = initialState({ needsApproval: input.category.needsApproval }, now);

  try {
    const created = await db.$transaction(async (tx) => {
      const ticket = await tx.ticket.create({
        data: {
          title: input.title,
          description: input.description,
          priority: input.priority,
          status: state.status,
          extra: input.extra,
          stepEnteredAt: state.stepEnteredAt,
          routedAt: state.routedAt,
          requesterId: actor.id,
          approverId: approver.approverId,
          groupId: input.category.groupId,
          categoryId: input.category.id,
          subCategoryId: input.subCategoryId,
          idempotencyKey,
        },
        include: WITH_NAMES,
      });
      for (const line of state.audit) {
        await tx.auditEvent.create({
          data: {
            ticketId: ticket.id,
            actorId: actor.id,
            type: line.type,
            fromStatus: line.fromStatus,
            toStatus: line.toStatus,
            // Says who approves, so the weaker case (the group lead as a fallback) stays visible in the history.
            diff: approver.source === "none" ? undefined : { approverSource: approver.source },
            createdAt: now,
          },
        });
      }
      await notify(tx, ticket.id, { kind: "create", actorId: actor.id, from: state.status }, now);
      return ticket;
    });
    return { ticket: toTicketDto(created), created: true };
  } catch (error) {
    // Two identical requests at the same moment: the database let only one in. The other returns it.
    if (idempotencyKey && isUniqueViolation(error)) {
      const existing = await findByKey(db, actor.id, idempotencyKey);
      if (existing) return replay(existing, input);
    }
    throw error;
  }
}

/**
 * One ticket as the API shows it, with NO permission check. Only for code that has just run an action the policy allowed
 * (for example an approval). Everything else must use getTicket.
 */
export async function loadTicketDto(db: PrismaClient, code: string): Promise<TicketDto> {
  const row = await db.ticket.findUnique({ where: { code }, include: WITH_NAMES });
  if (!row) throw new AppError("NOT_FOUND", "Ticket not found");
  return toTicketDto(row);
}

/** One ticket, if the person may see it. A ticket they may not see is a 404, the same as one that does not exist. */
export async function getTicket(db: PrismaClient, actor: PolicyUser, code: string): Promise<TicketDto> {
  if (!CODE.test(code)) throw new AppError("NOT_FOUND", "Ticket not found");
  const row = await db.ticket.findUnique({ where: { code }, include: WITH_NAMES });
  if (!row) throw new AppError("NOT_FOUND", "Ticket not found");
  const policyTicket: PolicyTicket = { requesterId: row.requesterId, approverId: row.approverId, groupId: row.groupId, status: row.status, routed: row.routedAt !== null };
  assertCan(actor, "ticket:view", policyTicket);
  return toTicketDto(row);
}

/**
 * My requests, newest first, one page at a time.
 * `total` is the number of all my requests that match the filters and the search (the cursor and the page size do not change it).
 * The search matches part of the title, or part of the ticket number, in any letter case. The text is passed as a value
 * (never joined into a command). Prisma does NOT escape the LIKE wildcards % and _, so ilike() does (lint bans a raw `contains`).
 */
export async function listTickets(db: PrismaClient, actor: PolicyUser, query: ListQuery): Promise<{ tickets: TicketSummaryDto[]; nextCursor: string | null; total: number }> {
  assertCan(actor, "ticket:create"); // anyone who may raise requests may list their own

  const matching: Prisma.TicketWhereInput = {
    requesterId: actor.id,
    ...(query.status ? { status: query.status } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.categoryKey ? { category: { key: query.categoryKey } } : {}),
    ...(query.search ? { OR: [{ title: ilike(query.search) }, { code: ilike(query.search) }] } : {}),
  };
  // The cursor needs its own OR, so it is combined with AND.
  const where: Prisma.TicketWhereInput = query.cursor
    ? { AND: [matching, { OR: [{ createdAt: { lt: query.cursor.createdAt } }, { createdAt: query.cursor.createdAt, id: { lt: query.cursor.id } }] }] }
    : matching;

  const [rows, total] = await Promise.all([
    db.ticket.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: query.limit + 1, // one more than the page, to know whether there is a next page
      select: {
        id: true, code: true, title: true, priority: true, status: true, createdAt: true, updatedAt: true, stepEnteredAt: true,
        category: { select: { key: true, name: true } }, subCategory: { select: { key: true, name: true } },
        group: { select: { name: true } }, approver: { select: { name: true } }, assignee: { select: { name: true } },
      },
    }),
    db.ticket.count({ where: matching }),
  ]);

  const page = rows.slice(0, query.limit);
  const last = page[page.length - 1];
  return {
    tickets: page.map(toTicketSummary),
    nextCursor: rows.length > query.limit && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    total,
  };
}

/** The numbers on the three cards of the home page: my requests that wait for approval, are being worked on, or are resolved. */
export async function getTicketStats(db: PrismaClient, actor: PolicyUser): Promise<TicketStats> {
  assertCan(actor, "ticket:create");
  const groups = await db.ticket.groupBy({ by: ["status"], where: { requesterId: actor.id }, _count: { _all: true } });
  return foldStats(groups.map((g) => ({ status: g.status, count: g._count._all })));
}
