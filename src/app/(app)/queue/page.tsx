import { Suspense } from "react";
import { QueueView } from "@/components/queue/queue-view";
import { listQueue } from "@/server/queue/service";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/policy";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { parseInboxQuery } from "@/server/tickets/query";

export default function QueuePage(props: PageProps<"/queue">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="mx-auto h-64 max-w-[870px] animate-pulse rounded-xl bg-secondary" />}>
      <Queue searchParams={props.searchParams} />
    </Suspense>
  );
}

/** The cursor of the address. One that cannot be read shows the first page. */
function queryOf(cursor: string | string[] | undefined) {
  try {
    return parseInboxQuery(new URLSearchParams(typeof cursor === "string" ? { cursor } : {}));
  } catch (error) {
    if (error instanceof AppError && error.code === "VALIDATION") return parseInboxQuery(new URLSearchParams());
    throw error;
  }
}

async function Queue({ searchParams }: { searchParams: PageProps<"/queue">["searchParams"] }) {
  // Every page checks the user itself. The layout is not a guard.
  const user = await requireUser();
  if (!can(user, "queue:view")) return <p className="rounded-xl border bg-card p-6 text-sm">Your account does not work on requests.</p>;
  const query = queryOf((await searchParams).cursor);
  const { items, nextCursor } = await listQueue(getDb(), user, query);
  return <QueueView items={items} nextCursor={nextCursor} paged={Boolean(query.cursor)} />;
}
