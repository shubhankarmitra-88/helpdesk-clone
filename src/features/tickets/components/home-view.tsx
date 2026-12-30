import { CircleCheck, Clock, Settings } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/features/tickets/components/empty-state";
import { FilterBar } from "@/features/tickets/components/filter-bar";
import { Pagination } from "@/features/tickets/components/pagination";
import { StatCard } from "@/features/tickets/components/stat-card";
import { TicketRow } from "@/features/tickets/components/ticket-row";
import { homeHref, nextPage, pageNumber, pageRange, previousPage } from "@/features/tickets/lib/home-params";
import type { HomeData } from "@/features/tickets/server/home";

/** The home page, as pure markup from its data: easy to test, no request needed. */
export function HomeView({ firstName, data, createdCode = null }: { firstName: string; data: HomeData; createdCode?: string | null }) {
  const { state, tickets, total, nextCursor, stats, categories } = data;
  const icons = new Map(categories.map((c) => [c.key, c.icon]));
  const filtered = Object.keys(state.filters).length > 0;
  const page = pageNumber(state);
  const previous = previousPage(state);

  return (
    <>
      <h1 className="text-[25px] font-bold">Hello, {firstName}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Here&apos;s everything you&apos;ve raised — select any request to view its status.</p>
      {createdCode && (
        <p role="status" className="mt-4 rounded-[10px] border border-pill-green/40 bg-pill-green/15 px-3 py-2 text-sm">Your request {createdCode} is submitted.</p>
      )}

      <section aria-label="Summary" className="mt-6 grid gap-3 sm:grid-cols-3">
        <StatCard label="Waiting on approval" value={stats.waitingForApproval} tone="yellow" icon={<Clock size={15} aria-hidden="true" />} />
        <StatCard label="Being worked on" value={stats.beingWorked} tone="purple" icon={<Settings size={15} aria-hidden="true" />} />
        <StatCard label="Resolved" value={stats.resolved} tone="green" icon={<CircleCheck size={15} aria-hidden="true" />} />
      </section>

      <div className="mt-6">
        <FilterBar categories={categories} filters={state.filters} />
      </div>

      <div className="mt-4 space-y-3">
        {tickets.length > 0 ? (
          <>
            <ul aria-label="Your requests" className="space-y-2">
              {tickets.map((ticket) => <TicketRow key={ticket.code} ticket={ticket} icon={icons.get(ticket.category.key) ?? ""} />)}
            </ul>
            <Pagination
              range={pageRange(page, tickets.length, total)}
              page={page}
              prevHref={previous ? homeHref(previous) : null}
              nextHref={nextCursor ? homeHref(nextPage(state, nextCursor)) : null}
            />
          </>
        ) : total === 0 ? (
          <EmptyState filtered={filtered} />
        ) : (
          <div className="rounded-xl border bg-card px-6 py-10 text-center text-sm">
            <p>There are no requests on this page.</p>
            <Link href={homeHref({ filters: state.filters, trail: [] })} className="mt-3 inline-block text-primary underline">Go to the first page</Link>
          </div>
        )}
      </div>
    </>
  );
}
