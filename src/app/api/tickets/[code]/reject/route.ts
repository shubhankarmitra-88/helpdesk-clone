import { decisionHandler } from "@/server/approvals/route-handler";
import { handleAuthed } from "@/server/auth/route";

/** The chosen approver rejects the request. The reason is required. Body: { reason, expectedVersion? }. Who may do it is decided by the permission policy inside the service. */
export const POST = handleAuthed<RouteContext<"/api/tickets/[code]/reject">>(decisionHandler("reject"));
