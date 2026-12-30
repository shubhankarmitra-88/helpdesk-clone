import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { AttachmentsSection } from "@/features/attachments/components/attachments-section";
import { CommentsSection } from "@/features/comments/components/comments-section";
import { DecisionPanel } from "@/features/approvals/components/decision-panel";
import { MetaGrid } from "@/features/tickets/components/meta-grid";
import { Stepper } from "@/features/tickets/components/stepper";
import { TicketActions } from "@/features/tickets/components/ticket-actions";
import { Timeline } from "@/features/tickets/components/timeline";
import { WorkActions } from "@/features/tickets/components/work-actions";
import { Badge } from "@/shared/ui/badge";
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_LABEL, STATUS_TONE } from "@/features/tickets/lib/ticket-labels";
import { stepsFor } from "@/features/tickets/lib/ticket-view";
import type { TicketDetail } from "@/features/tickets/server/detail";

const heading = "mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground";

/** The ticket page from its data. Only the decision panel and the actions are interactive. */
export function TicketDetailView({ detail }: { detail: TicketDetail }) {
  const { ticket, fields, timeline, approved, canDecide, backTo, canEdit, canWithdraw, fieldDefs } = detail;
  return (
    <article className="mx-auto max-w-[870px] space-y-5">
      <Link href={backTo} className="inline-flex items-center gap-2 text-sm hover:underline"><ArrowLeft size={16} aria-hidden="true" /> Back</Link>
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-secondary px-2 py-0.5 font-mono text-xs">{ticket.code}</span>
          <Badge tone={STATUS_TONE[ticket.status]}>{STATUS_LABEL[ticket.status]}</Badge>
          <Badge tone={PRIORITY_TONE[ticket.priority]}>{PRIORITY_LABEL[ticket.priority]}</Badge>
        </div>
        <h1 className="mt-2 break-words text-[22px] font-bold">{ticket.title}</h1>
      </header>
      <Stepper steps={stepsFor(ticket, approved)} />
      {canDecide && <DecisionPanel code={ticket.code} version={ticket.version} />}
      <WorkActions code={ticket.code} version={ticket.version} canPickUp={detail.canPickUp} canStart={detail.canStart} canResolve={detail.canResolve} canClose={detail.canClose} assignees={detail.assignees} />
      <TicketActions ticket={ticket} fields={fieldDefs} canEdit={canEdit} canWithdraw={canWithdraw} />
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
        <h2 className={heading}>Attachments</h2>
        <AttachmentsSection code={ticket.code} attachments={detail.attachments} canAdd={detail.canAttach} />
      </section>
      <section>
        <h2 className={heading}>Comments</h2>
        <CommentsSection code={ticket.code} comments={detail.comments} canComment={detail.canComment} canCommentInternal={detail.canCommentInternal} />
      </section>
      <section>
        <h2 className={heading}>Activity</h2>
        <Timeline entries={timeline} group={ticket.group.name} />
      </section>
    </article>
  );
}
