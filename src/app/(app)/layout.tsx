import { Sidebar } from "@/components/sidebar";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Sidebar />
      <main className="min-h-screen pl-[var(--sidebar-width)]">
        <div className="mx-auto max-w-[1330px] px-5 py-6">{children}</div>
      </main>
    </>
  );
}
