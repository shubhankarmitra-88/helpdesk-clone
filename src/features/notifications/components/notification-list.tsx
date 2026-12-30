import Link from "next/link";
import { ago, NOTIFICATION_TEXT } from "@/features/notifications/lib/text";
import type { NotificationDto } from "@/features/notifications/server/service";
import { formatWhen } from "@/features/tickets/lib/ticket-view";

export function NotificationList({ items, now, onOpen }: { items: NotificationDto[]; now: Date; onOpen: (item: NotificationDto) => void }) {
  if (items.length === 0) return <p className="p-4 text-sm text-muted-foreground">Nothing new.</p>;
  return (
    <ul aria-label="Notifications" className="max-h-96 divide-y overflow-y-auto">
      {items.map((item) => (
        <li key={item.id}>
          <Link href={`/tickets/${item.code}`} onClick={() => onOpen(item)} className={`block px-4 py-2.5 text-sm hover:bg-secondary ${item.read ? "" : "bg-primary/5"}`}>
            <span className="font-semibold">{item.code}</span> {NOTIFICATION_TEXT[item.type]}
            {!item.read && <span className="sr-only"> (Unread)</span>}
            <span className="block truncate text-xs text-muted-foreground">{item.title}</span>
            <time className="block text-xs text-muted-foreground" dateTime={item.createdAt} title={formatWhen(item.createdAt)}>{ago(item.createdAt, now)}</time>
          </Link>
        </li>
      ))}
    </ul>
  );
}
