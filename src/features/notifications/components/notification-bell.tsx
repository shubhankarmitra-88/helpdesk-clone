"use client";

import { Bell } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { NotificationList } from "@/features/notifications/components/notification-list";
import type { NotificationDto } from "@/features/notifications/server/service";

type State = { items: NotificationDto[]; unread: number };
const EVERY = 60_000;

/**
 * The bell of the side bar. The side bar stays on screen while pages change, so the bell asks the API itself:
 * on each new page, when it is opened, and once a minute while the tab is in front.
 */
export function NotificationBell() {
  const path = usePathname();
  const [state, setState] = useState<State>({ items: [], unread: 0 });
  // The page the list was opened on: going to another page closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const open = openOn === path;

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications");
      if (response.ok) setState((await response.json()) as State);
    } catch {
      // offline: keep what is shown, try again later
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set after the answer arrives
    void load();
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), EVERY);
    return () => clearInterval(timer);
  }, [load, path]);

  async function mark(body: { ids: string[] } | { all: true }) {
    await fetch("/api/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
    await load();
  }

  return (
    <div className="relative" onKeyDown={(e) => e.key === "Escape" && setOpenOn(null)}>
      <button
        type="button"
        aria-label={state.unread > 0 ? `Notifications, ${state.unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative rounded p-1 hover:bg-white/10"
        onClick={() => {
          setOpenOn(open ? null : path);
          setNow(new Date());
          if (!open) void load();
        }}
      >
        <Bell size={16} />
        {state.unread > 0 && <span aria-hidden className="absolute right-0 top-0 size-2 rounded-full bg-red-500" />}
      </button>
      {open && now && (
        <div role="dialog" aria-label="Notifications" className="absolute bottom-9 left-0 z-20 w-80 rounded-xl border bg-card text-foreground shadow-lg">
          <div className="flex items-center justify-between border-b px-4 py-2">
            <p className="text-sm font-semibold">Notifications</p>
            {state.unread > 0 && <button type="button" className="text-xs underline" onClick={() => void mark({ all: true })}>Mark all read</button>}
          </div>
          <NotificationList
            items={state.items}
            now={now}
            onOpen={(item) => {
              setOpenOn(null);
              if (!item.read) void mark({ ids: [item.id] });
            }}
          />
        </div>
      )}
    </div>
  );
}
