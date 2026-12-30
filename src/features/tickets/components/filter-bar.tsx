import { Search } from "lucide-react";
import Link from "next/link";
import { FilterForm } from "@/features/tickets/components/filter-form";
import type { HomeFilters } from "@/features/tickets/lib/home-params";
import { PRIORITY_LABEL, STATUS_LABEL } from "@/features/tickets/lib/ticket-labels";
import { PRIORITIES } from "@/features/tickets/server/input";
import { TICKET_STATUSES } from "@/features/tickets/server/workflow/status";

const control = "h-9 w-full rounded-lg border bg-card px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring";
const label = "label-mono mb-1.5 block text-[10.5px] text-muted-foreground";

/** Status, category and priority (as in the reference) and a search box. A plain GET form: the address is the state. */
export function FilterBar({ categories, filters }: { categories: { key: string; name: string }[]; filters: HomeFilters }) {
  const active = Object.keys(filters).length > 0;
  // A filter by a request type that was switched off is not in the list. Keep it visible, so the filter is never hidden.
  const unknownCategory = filters.category !== undefined && !categories.some((c) => c.key === filters.category);
  return (
    <FilterForm values={{ status: filters.status ?? "", category: filters.category ?? "", priority: filters.priority ?? "", q: filters.search ?? "" }} action="/" method="get" role="search" aria-label="Filter your requests" className="flex flex-wrap items-end gap-4 rounded-xl border bg-card p-3.5">
      <div className="w-full sm:w-auto">
        <label htmlFor="filter-status" className={label}>Status</label>
        <select id="filter-status" name="status" defaultValue={filters.status ?? ""} className={control}>
          <option value="">Any status</option>
          {TICKET_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      <div className="w-full sm:w-auto">
        <label htmlFor="filter-category" className={label}>Category</label>
        <select id="filter-category" name="category" defaultValue={filters.category ?? ""} className={control}>
          <option value="">Any category</option>
          {categories.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          {unknownCategory && <option value={filters.category}>{filters.category}</option>}
        </select>
      </div>
      <div className="w-full sm:w-auto">
        <label htmlFor="filter-priority" className={label}>Priority</label>
        <select id="filter-priority" name="priority" defaultValue={filters.priority ?? ""} className={control}>
          <option value="">Any priority</option>
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
      </div>
      <div className="min-w-[220px] flex-1">
        <label htmlFor="filter-q" className={label}>Search</label>
        <div className="flex gap-2">
          <input id="filter-q" type="search" name="q" defaultValue={filters.search ?? ""} maxLength={100} placeholder="Title or ticket number" autoComplete="off" className={`${control} min-w-0`} />
          <button type="submit" className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            <Search size={14} aria-hidden="true" /> Search
          </button>
        </div>
      </div>
      {active && <Link href="/" className="pb-2 text-sm text-primary underline">Clear filters</Link>}
    </FilterForm>
  );
}
