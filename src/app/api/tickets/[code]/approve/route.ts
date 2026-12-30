import { decisionHandler } from "@/features/approvals/server/route-handler";
import { handleAuthed } from "@/shared/auth/route";

/** The chosen approver (or someone who acts for them) approves the request: it goes to its group. Body: { expectedVersion? }. Who may do it is decided by the permission policy inside the service. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/approve">>(decisionHandler("approve"));
