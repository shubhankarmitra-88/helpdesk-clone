import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/server/auth/current-user";

export default function Home() {
  // The page waits for the session inside its own boundary, so navigation shows the skeleton at once.
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <HomeContent />
    </Suspense>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" className="animate-pulse space-y-3">
      <div className="h-7 w-64 rounded bg-secondary" />
      <div className="h-4 w-96 max-w-full rounded bg-secondary" />
      <div className="mt-6 h-16 rounded-lg bg-secondary" />
    </div>
  );
}

async function HomeContent() {
  // Every page checks the user itself. The layout is not a guard: Next.js renders layout and page separately.
  const user = await requireUser();
  return (
    <>
      <h1 className="text-[25px] font-bold">Good morning, {user.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Here&apos;s everything you&apos;ve raised — select any request to view its status.</p>
      <div className="mt-6 rounded-lg border bg-card p-4">
        <span className="label-mono text-orange-deep">TN-000028</span>{" "}
        <Badge tone="red">High</Badge> <Badge tone="yellow">Pending Assignment</Badge>
      </div>
      <p className="mt-6 text-sm">
        Token preview: <a className="text-primary underline" href="/design">/design</a>
      </p>
    </>
  );
}
