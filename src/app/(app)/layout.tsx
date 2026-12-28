import { Suspense } from "react";
import { Sidebar } from "@/components/sidebar";
import { requireUser } from "@/server/auth/current-user";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // Reading the session is request-time work, so it streams in behind a boundary (Cache Components).
  return (
    <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
      <AuthedShell>{children}</AuthedShell>
    </Suspense>
  );
}

async function AuthedShell({ children }: { children: React.ReactNode }) {
  const user = await requireUser(); // redirects to /login when signed out or deactivated
  return (
    <>
      <Sidebar userName={user.name} />
      <main className="min-h-screen pl-[var(--sidebar-width)]">
        <div className="mx-auto max-w-[1330px] px-5 py-6">{children}</div>
      </main>
    </>
  );
}
