import Link from "next/link";
import { CategoryIcon } from "@/features/tickets/components/category-icon";
import { Badge } from "@/shared/ui/badge";
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE, statusLine } from "@/features/tickets/lib/ticket-labels";
import type { TicketSummaryDto } from "@/features/tickets/server/dto";

/** One request in the list: the whole row is one link to the ticket page. React escapes the text, so a title with markup is only text. */
export function TicketRow({ ticket, icon }: { ticket: TicketSummaryDto; icon: string }) {
  return (
    <li>
      <Link
        href={`/tickets/${encodeURIComponent(ticket.code)}`}
        className="flex items-center gap-3 rounded-xl border bg-card px-3.5 py-3 transition-colors hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-pill-purple/15 text-pill-purple">
          <CategoryIcon name={icon} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">{ticket.title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            <span className="font-mono font-bold text-orange-deep">{ticket.code}</span> · {statusLine(ticket)}
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap justify-end gap-2">
          <Badge tone={PRIORITY_TONE[ticket.priority]}>{PRIORITY_LABEL[ticket.priority]}</Badge>
          <Badge tone={STATUS_TONE[ticket.status]}>{STATUS_LABEL[ticket.status]}</Badge>
        </span>
      </Link>
    </li>
  );
}
