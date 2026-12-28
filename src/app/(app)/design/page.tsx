import { Suspense } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/server/auth/current-user";

const swatches = [
  ["background", "bg-background"], ["card", "bg-card"], ["primary", "bg-primary"], ["orange-deep", "bg-orange-deep"],
  ["secondary", "bg-secondary"], ["muted-foreground", "bg-muted-foreground"], ["border", "bg-border"],
  ["destructive", "bg-destructive"], ["sidebar", "bg-sidebar"], ["topbar", "bg-topbar"],
  ["pill-purple", "bg-pill-purple"], ["pill-green", "bg-pill-green"], ["pill-red", "bg-pill-red"], ["pill-yellow", "bg-pill-yellow"],
];

export default function DesignPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-[25px] font-bold">Design tokens</h1>
      <Suspense fallback={<div aria-busy="true" className="h-64 animate-pulse rounded-lg bg-secondary" />}>
        <DesignContent />
      </Suspense>
    </div>
  );
}

async function DesignContent() {
  await requireUser(); // every page checks the user itself (the layout is not a guard)
  return (
    <>
      <section>
        <h2 className="label-mono mb-3 text-orange-deep">Colors</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {swatches.map(([name, cls]) => (
            <div key={name} className="rounded-lg border bg-card p-2">
              <div className={`h-12 rounded-md border ${cls}`} />
              <div className="mt-1.5 text-xs">{name}</div>
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="label-mono text-orange-deep">Typography</h2>
        <p className="font-display text-[25px] font-bold">Red Hat Display 700 — Good morning</p>
        <p className="font-sans text-sm">Red Hat Text — body and UI text.</p>
        <p className="font-mono text-sm">Red Hat Mono — TN-000028 0123456789</p>
      </section>
      <section className="space-y-3">
        <h2 className="label-mono text-orange-deep">Components</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Button>Draft my request →</Button>
          <Button disabled>Disabled</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone="red">High</Badge>
          <Badge tone="yellow">Pending Assignment</Badge>
          <Badge tone="green">Resolved</Badge>
          <Badge tone="purple">Being worked on</Badge>
        </div>
      </section>
    </>
  );
}
