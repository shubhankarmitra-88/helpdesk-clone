import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { Sidebar } from "@/shared/layout/sidebar";

// The layout is static on purpose: it is not a security boundary (Next.js renders pages separately).
// Each page checks the user itself and wraps its request-time work in its own <Suspense>.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* The layout joins the two: shared/ must not depend on a feature. */}
      <Sidebar bell={<NotificationBell />} />
      <main className="min-h-screen pl-[var(--sidebar-width)]">
        <div className="mx-auto max-w-[1330px] px-5 py-6">{children}</div>
      </main>
    </>
  );
}
