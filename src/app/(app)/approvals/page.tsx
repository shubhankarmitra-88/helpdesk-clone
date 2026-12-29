import { Suspense } from "react";
import { InboxView } from "@/components/approvals/inbox-view";
import { listApprovals } from "@/server/approvals/service";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/policy";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { parseInboxQuery } from "@/server/tickets/query";

export default function ApprovalsPage(props: PageProps<"/approvals">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="mx-auto h-64 max-w-[870px] animate-pulse rounded-xl bg-secondary" />}>
      <Inbox searchParams={props.searchParams} />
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

async function Inbox({ searchParams }: { searchParams: PageProps<"/approvals">["searchParams"] }) {
  // Every page checks the user itself. The layout is not a guard.
  const user = await requireUser();
  if (!can(user, "approvals:view")) return <p className="rounded-xl border bg-card p-6 text-sm">Your account does not approve requests.</p>;
  const query = queryOf((await searchParams).cursor);
  const { items, nextCursor } = await listApprovals(getDb(), user, query);
  return <InboxView items={items} nextCursor={nextCursor} paged={Boolean(query.cursor)} />;
}
