import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { MetaGrid } from "@/components/tickets/meta-grid";
import { Stepper } from "@/components/tickets/stepper";
import { Timeline } from "@/components/tickets/timeline";
import { Badge } from "@/components/ui/badge";
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE } from "@/lib/ticket-labels";
import { stepsFor } from "@/lib/ticket-view";
import type { TicketDetail } from "@/server/tickets/detail";

const heading = "mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground";

/** The ticket page, as pure markup from its data. Read only: the actions come in later steps. */
export function TicketDetailView({ detail }: { detail: TicketDetail }) {
  const { ticket, fields, timeline, approved } = detail;
  return (
    <article className="mx-auto max-w-[870px] space-y-5">
      <Link href="/" className="inline-flex items-center gap-2 text-sm hover:underline"><ArrowLeft size={16} aria-hidden="true" /> Back</Link>
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-secondary px-2 py-0.5 font-mono text-xs">{ticket.code}</span>
          <Badge tone={STATUS_TONE[ticket.status]}>{STATUS_LABEL[ticket.status]}</Badge>
          <Badge tone={PRIORITY_TONE[ticket.priority]}>{PRIORITY_LABEL[ticket.priority]}</Badge>
        </div>
        <h1 className="mt-2 break-words text-[22px] font-bold">{ticket.title}</h1>
      </header>
      <Stepper steps={stepsFor(ticket, approved)} />
      <MetaGrid ticket={ticket} />
      <section>
        <h2 className={heading}>Description</h2>
        <p className="whitespace-pre-wrap break-words rounded-xl border bg-card p-5 text-sm">{ticket.description}</p>
      </section>
      {fields.length > 0 && (
        <section>
          <h2 className={heading}>Additional details</h2>
          <dl className="space-y-3 rounded-xl border bg-card p-5">
            {fields.map((field) => (
              <div key={field.label}>
                <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{field.label}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm">{field.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section>
        <h2 className={heading}>Activity</h2>
        <Timeline entries={timeline} group={ticket.group.name} />
      </section>
    </article>
  );
}
