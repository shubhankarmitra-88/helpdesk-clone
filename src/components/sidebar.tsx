import { Bell, Home, LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { signOutAction } from "@/app/(app)/actions";
import { getCurrentUser } from "@/server/auth/current-user";

/**
 * The frame (logo, navigation, sign-out) is static, so it is part of the prerendered shell and stays on
 * screen during navigation. Only the user's name needs the request, so only it streams in.
 * `data-shell` is checked by `npm run check:shell`.
 */
export function Sidebar() {
  return (
    <aside data-shell="app" className="fixed inset-y-0 left-0 flex w-[var(--sidebar-width)] flex-col bg-sidebar p-3.5 text-topbar-foreground">
      <div className="px-1 pb-4 pt-1 font-display text-[15px] font-bold text-white">Helpdesk</div>
      <Link
        href="/tickets/new"
        className="flex items-center justify-center gap-2 rounded-[10px] bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        <Plus size={16} /> New request
      </Link>
      <nav className="mt-4">
        <Link href="/" className="flex items-center gap-2.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-semibold text-white">
          <Home size={16} /> My Tickets
        </Link>
      </nav>
      <div className="mt-auto flex items-center gap-3 border-t border-white/10 pt-3 text-sm">
        <Bell size={16} />
        <Suspense fallback={<span aria-hidden className="h-4 min-w-0 flex-1 animate-pulse rounded bg-white/10" />}>
          <SidebarUserName />
        </Suspense>
        <form action={signOutAction}>
          <button type="submit" aria-label="Sign out" title="Sign out" className="rounded p-1 hover:bg-white/10">
            <LogOut size={16} />
          </button>
        </form>
      </div>
    </aside>
  );
}

// Not a guard. It only shows a name. Pages decide access with requireUser().
async function SidebarUserName() {
  const user = await getCurrentUser();
  return <span className="min-w-0 flex-1 truncate">{user?.name ?? ""}</span>;
}
