import { notFound } from "next/navigation";
import { Suspense } from "react";
import { TicketDetailView } from "@/components/tickets/ticket-detail-view";
import { requireUser } from "@/server/auth/current-user";
import { getDb } from "@/server/db";
import { AppError } from "@/server/errors";
import { loadTicketDetail } from "@/server/tickets/detail";

export default function TicketPage(props: PageProps<"/tickets/[code]">) {
  return (
    <Suspense fallback={<div aria-busy="true" className="mx-auto h-96 max-w-[870px] animate-pulse rounded-xl bg-secondary" />}>
      <TicketContent params={props.params} />
    </Suspense>
  );
}

async function TicketContent({ params }: { params: PageProps<"/tickets/[code]">["params"] }) {
  // Every page checks the user itself. The layout is not a guard.
  const user = await requireUser();
  const { code } = await params;
  // A ticket the person may not see and a ticket that does not exist look the same.
  const detail = await loadTicketDetail(getDb(), user, code).catch((error: unknown) => {
    if (error instanceof AppError && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  return <TicketDetailView detail={detail} />;
}
