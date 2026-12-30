import { Suspense } from "react";
import { NewRequestForm } from "@/features/tickets/components/new-request-form";
import { requireUser } from "@/shared/auth/current-user";
import { can } from "@/shared/auth/policy";
import { listCatalog } from "@/features/catalog/server/service";
import { getDb } from "@/shared/server/db";

export default function NewRequestPage() {
  return (
    <div className="mx-auto max-w-[650px]">
      <h1 className="text-[25px] font-bold">Raise a request</h1>
      <p className="mt-1 text-sm text-muted-foreground">Choose a category and tell us what you need.</p>
      <div className="mt-6">
        <Suspense fallback={<div aria-busy="true" className="h-96 animate-pulse rounded-xl bg-secondary" />}>
          <NewRequestContent />
        </Suspense>
      </div>
    </div>
  );
}

async function NewRequestContent() {
  // Every page checks the user itself. The layout is not a guard.
  const user = await requireUser();
  if (!can(user, "ticket:create")) return <p className="rounded-xl border bg-card p-6 text-sm">Your account cannot raise requests.</p>;
  return <NewRequestForm catalog={await listCatalog(getDb())} />;
}
