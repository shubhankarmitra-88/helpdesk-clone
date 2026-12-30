import { formatWhen } from "@/features/tickets/lib/ticket-view";
import type { TicketDto } from "@/features/tickets/server/dto";

export function MetaGrid({ ticket }: { ticket: TicketDto }) {
  const items: [string, string][] = [
    ["Category", ticket.category.name],
    ["Sub-category", ticket.subCategory?.name ?? "None"],
    ["Requester", ticket.requester.name],
    ["Approver", ticket.approver?.name ?? "Not needed"],
    ["Assignee", ticket.assignee?.name ?? "Waiting to be picked up"],
    ["Group", ticket.group.name],
    ["Created", formatWhen(ticket.createdAt)],
    ["Updated", formatWhen(ticket.updatedAt)],
  ];
  return (
    <dl className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-3">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
