import { Suspense } from "react";
import { HomeView } from "@/features/tickets/components/home-view";
import { readCreatedCode } from "@/features/tickets/lib/new-request";
import { can } from "@/shared/auth/policy";
import { requireUser } from "@/shared/auth/current-user";
import { getDb } from "@/shared/server/db";
import { loadHome } from "@/features/tickets/server/home";

export default function Home(props: PageProps<"/">) {
  // The page waits for the session and the address inside its own boundary, so navigation shows the skeleton at once
  // and the app frame (the layout) stays in the static shell.
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent searchParams={props.searchParams} />
    </Suspense>
  );
}

const bar = "animate-pulse rounded-xl bg-secondary";

function HomeSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <div className="space-y-2">
        <div className="h-7 w-56 animate-pulse rounded bg-secondary" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-secondary" />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className={`h-[104px] ${bar}`} />)}</div>
      <div className={`h-[76px] ${bar}`} />
      <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className={`h-14 ${bar}`} />)}</div>
    </div>
  );
}

async function HomeContent({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  // Every page checks the user itself. The layout is not a guard: Next.js renders layout and page separately.
  const user = await requireUser();
  if (!can(user, "ticket:create")) {
    return <p className="rounded-xl border bg-card p-6 text-sm">Your account cannot raise requests, so there is no list of your requests to show.</p>;
  }
  const params = await searchParams;
  const data = await loadHome(getDb(), user, params);
  return <HomeView firstName={user.name.split(" ")[0] ?? user.name} data={data} createdCode={readCreatedCode(params.created)} />;
}
