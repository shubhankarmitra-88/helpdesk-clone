import { decisionHandler } from "@/features/approvals/server/route-handler";
import { handleAuthed } from "@/shared/auth/route";

/** The chosen approver sends the request back to the requester. The reason is required. Body: { reason, expectedVersion? }. Who may do it is decided by the permission policy inside the service. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/request-changes">>(decisionHandler("request_changes"));
