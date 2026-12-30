import { formatWhen, timelineText, type TimelineEntry } from "@/features/tickets/lib/ticket-view";

export function Timeline({ entries, group }: { entries: TimelineEntry[]; group: string }) {
  return (
    <ol className="space-y-3 rounded-xl border bg-card p-5">
      {entries.map((entry) => {
        const { title, details } = timelineText(entry, group);
        return (
          <li key={entry.id} className="border-l-2 pl-3">
            <p className="text-sm font-medium">{title}</p>
            {details.map((detail) => <p key={detail} className="whitespace-pre-wrap break-words text-sm">{detail}</p>)}
            <time dateTime={entry.at} className="text-xs text-muted-foreground">{formatWhen(entry.at)}</time>
          </li>
        );
      })}
    </ol>
  );
}
