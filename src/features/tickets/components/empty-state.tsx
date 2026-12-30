import { Plus } from "lucide-react";
import Link from "next/link";

/** Shown when the list has no rows. Two cases: no requests at all (offer the form), or the filters match nothing (offer to clear them). */
export function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="rounded-xl border bg-card px-6 py-10 text-center">
      <p className="font-display text-base font-bold">{filtered ? "No requests match" : "No requests yet"}</p>
      <p className="mt-1 text-sm text-muted-foreground">{filtered ? "Try other filters, or a shorter search." : "When you raise a request, it appears here with its status."}</p>
      {filtered ? (
        <Link href="/" className="mt-4 inline-flex rounded-[10px] border bg-card px-4 py-2 text-sm font-medium hover:bg-secondary">Clear filters</Link>
      ) : (
        <Link href="/tickets/new" className="mt-4 inline-flex items-center gap-2 rounded-[10px] bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">
          <Plus size={16} aria-hidden="true" /> New request
        </Link>
      )}
    </div>
  );
}
