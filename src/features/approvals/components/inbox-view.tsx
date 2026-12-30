import Link from "next/link";
import { Badge } from "@/shared/ui/badge";
import { PRIORITY_LABEL, PRIORITY_TONE } from "@/features/tickets/lib/ticket-labels";
import { formatWhen } from "@/features/tickets/lib/ticket-view";
import type { ApprovalItemDto } from "@/features/approvals/server/dto";

/** The approver's inbox, as pure markup. The one that waits longest is first (the service orders it). */
export function InboxView({ items, nextCursor, paged }: { items: ApprovalItemDto[]; nextCursor: string | null; paged: boolean }) {
  return (
    <div className="mx-auto max-w-[870px]">
      <h1 className="text-[25px] font-bold">Approvals</h1>
      <p className="mt-1 text-sm text-muted-foreground">Requests that wait for your decision, the oldest first.</p>
      {items.length === 0 ? (
        <p className="mt-6 rounded-xl border bg-card px-6 py-10 text-center text-sm">Nothing is waiting for your approval.</p>
      ) : (
        <ul aria-label="Waiting for your approval" className="mt-6 space-y-2">
          {items.map((item) => (
            <li key={item.code}>
              <Link href={`/tickets/${encodeURIComponent(item.code)}`} className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 hover:bg-secondary">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{item.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {item.code} · {item.requester.name} · {item.category.name} · waiting since {formatWhen(item.waitingSince)}
                  </span>
                </span>
                <Badge tone={PRIORITY_TONE[item.priority]}>{PRIORITY_LABEL[item.priority]}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <nav aria-label="Pagination" className="mt-4 flex justify-end gap-4 text-sm">
        {paged && <Link href="/approvals" className="text-primary underline">First page</Link>}
        {nextCursor && <Link href={`/approvals?cursor=${encodeURIComponent(nextCursor)}`} className="text-primary underline">Next</Link>}
      </nav>
    </div>
  );
}
