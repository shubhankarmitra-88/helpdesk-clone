import { canActAsApprover, type PolicyUser } from "@/shared/auth/policy";
import { AppError } from "@/shared/server/errors";

export type ApproverChoice = { approverId: string | null; source: "none" | "manager" | "group_lead" };

/**
 * Who must approve a new ticket (a snapshot taken when the ticket is created).
 * - The category needs no approval: nobody.
 * - Otherwise the requester's manager, if that person is active, can approve (APPROVER or LEAD role) and is not the requester.
 * - Otherwise the lead of the category's resolver group, under the same conditions. (Decided with the product owner. The
 *   same person may later work the ticket, so the history records which of the two was used.)
 * - Otherwise the request is refused (NO_APPROVER): a ticket nobody can approve would wait forever.
 * Nobody is ever the approver of their own request.
 */
export function pickApprover(input: { needsApproval: boolean; requesterId: string; manager: PolicyUser | null; groupLead: PolicyUser | null }): ApproverChoice {
  if (!input.needsApproval) return { approverId: null, source: "none" };

  const usable = (user: PolicyUser | null): user is PolicyUser => user !== null && user.id !== input.requesterId && canActAsApprover(user);
  if (usable(input.manager)) return { approverId: input.manager.id, source: "manager" };
  if (usable(input.groupLead)) return { approverId: input.groupLead.id, source: "group_lead" };
  throw new AppError("NO_APPROVER", "No approver is available for this request. Ask an admin to set your manager.");
}
