import type { PrismaClient } from "@/generated/prisma/client";
import { parseHomeParams, toListQuery, type HomeState } from "@/features/tickets/lib/home-params";
import type { PolicyUser } from "@/shared/auth/policy";
import { listCatalog } from "@/features/catalog/server/service";
import { AppError } from "@/shared/server/errors";
import type { TicketSummaryDto } from "@/features/tickets/server/dto";
import { parseListQuery } from "@/features/tickets/server/query";
import { getTicketStats, listTickets } from "@/features/tickets/server/service";
import type { TicketStats } from "@/features/tickets/server/stats";

export type HomeData = {
  /** The state that was really used (a bad cursor in the address is dropped). */
  state: HomeState;
  tickets: TicketSummaryDto[];
  total: number;
  nextCursor: string | null;
  /** The three cards. They count ALL my requests, whatever the filters say. */
  stats: TicketStats;
  /** For the filter and the icon of each line. */
  categories: { key: string; name: string; icon: string }[];
};

/**
 * Everything the home page shows, from the web address. Reading the address never fails (bad values are dropped).
 * A cursor that cannot be read (the address was edited) is dropped too, and the page shows page 1 of the same filters.
 */
export async function loadHome(db: PrismaClient, actor: PolicyUser, raw: Record<string, string | string[] | undefined>): Promise<HomeData> {
  let state = parseHomeParams(raw);

  const list = async (s: HomeState) => listTickets(db, actor, parseListQuery(toListQuery(s)));
  const [catalog, stats, page] = await Promise.all([
    listCatalog(db),
    getTicketStats(db, actor),
    list(state).catch(async (error: unknown) => {
      if (!(error instanceof AppError) || error.code !== "VALIDATION" || !state.cursor) throw error;
      state = { filters: state.filters, trail: [] };
      return list(state);
    }),
  ]);

  return {
    state,
    tickets: page.tickets,
    total: page.total,
    nextCursor: page.nextCursor,
    stats,
    categories: catalog.map((c) => ({ key: c.key, name: c.name, icon: c.icon })),
  };
}
