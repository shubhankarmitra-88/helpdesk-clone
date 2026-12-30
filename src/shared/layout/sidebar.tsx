import { Bell, CircleCheck, Home, Inbox, LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { signOutAction } from "@/app/(app)/actions";
import { navClass } from "@/shared/layout/nav-class";
import { NavLink } from "@/shared/layout/nav-link";
import { getCurrentUser } from "@/shared/auth/current-user";
import { can } from "@/shared/auth/policy";

/**
 * The frame (logo, navigation, sign-out) is static, so it is part of the prerendered shell and stays on
 * screen during navigation. Only the user's name needs the request, so only it streams in.
 * `data-shell` is checked by `npm run check:shell`.
 */
export function Sidebar({ bell }: { bell: React.ReactNode }) {
  return (
    <aside data-shell="app" className="fixed inset-y-0 left-0 flex w-[var(--sidebar-width)] flex-col bg-sidebar p-3.5 text-topbar-foreground">
      <div className="px-1 pb-4 pt-1 font-display text-[15px] font-bold text-white">Helpdesk</div>
      <Link
        href="/tickets/new"
        className="flex items-center justify-center gap-2 rounded-[10px] bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        <Plus size={16} /> New request
      </Link>
      <nav className="mt-4 space-y-1">
        {/* The current page is known only at request time on a ticket page, so the link without highlight is the shell. */}
        <Suspense fallback={<Link href="/" className={navClass}><Home size={16} /> My Tickets</Link>}>
          <NavLink href="/"><Home size={16} /> My Tickets</NavLink>
        </Suspense>
        <Suspense fallback={null}>
          <QueueLink />
        </Suspense>
        <Suspense fallback={null}>
          <ApprovalsLink />
        </Suspense>
      </nav>
      <div className="mt-auto flex items-center gap-3 border-t border-white/10 pt-3 text-sm">
        {/* usePathname needs the request on a ticket page, so the shell has the icon without the button. */}
        <Suspense fallback={<Bell size={16} />}>
          {bell}
        </Suspense>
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

async function QueueLink() {
  const user = await getCurrentUser();
  if (!user || !can(user, "queue:view")) return null;
  return <NavLink href="/queue"><Inbox size={16} /> Queue</NavLink>;
}

// Not a guard: the page and the API check the permission. This only hides a link that would be of no use.
async function ApprovalsLink() {
  const user = await getCurrentUser();
  if (!user || !can(user, "approvals:view")) return null;
  return <NavLink href="/approvals"><CircleCheck size={16} /> Approvals</NavLink>;
}

// Not a guard. It only shows a name. Pages decide access with requireUser().
async function SidebarUserName() {
  const user = await getCurrentUser();
  return <span className="min-w-0 flex-1 truncate">{user?.name ?? ""}</span>;
}
