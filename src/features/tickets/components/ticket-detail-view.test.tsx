import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TicketDetail } from "@/features/tickets/server/detail";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { TicketDetailView } = await import("@/features/tickets/components/ticket-detail-view");

const detail = (over: Partial<TicketDetail["ticket"]> = {}, rest: Partial<TicketDetail> = {}): TicketDetail => ({
  ticket: {
    code: "TN-000028", title: "Laptop drops", description: "Line one\nLine two", priority: "HIGH", status: "PENDING_ASSIGNMENT", version: 1, extra: {},
    createdAt: "2026-12-07T09:58:00.000Z", updatedAt: "2026-12-08T16:48:00.000Z", stepEnteredAt: "2026-12-07T09:58:00.000Z", resolvedAt: null,
    category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
    requester: { name: "Rita" }, approver: { name: "Maya" }, assignee: null, group: { name: "IT Help Desk" }, ...over,
  },
  fields: [{ label: "Justification", value: "Because" }],
  timeline: [
    { id: "1", type: "CREATED", at: "2026-12-07T09:58:00.000Z", actor: "Rita", toStatus: null, reason: null, assignee: null, changes: [], changed: [], byTeamLead: false },
    { id: "2", type: "APPROVED", at: "2026-12-08T16:48:00.000Z", actor: "Maya", toStatus: "APPROVED", reason: null, assignee: null, changes: [], changed: [], byTeamLead: false },
  ],
  approved: true,
  canDecide: false,
  canEdit: false,
  canWithdraw: false,
  fieldDefs: [],
  backTo: "/",
  canPickUp: false,
  canStart: false,
  canResolve: false,
  canClose: false,
  assignees: [],
  comments: [],
  attachments: [],
  canAttach: false,
  canComment: false,
  canCommentInternal: false,
  ...rest,
});
const html = (d = detail()) => renderToStaticMarkup(<TicketDetailView detail={d} />);
const text = (d = detail()) => html(d).replace(/<[^>]+>/g, "|");

describe("TicketDetailView", () => {
  it("has a back link and the header with number, status, priority and one h1", () => {
    const out = html();
    expect(out).toMatch(/<a[^>]*href="\/"[^>]*>(<svg[^]*?<\/svg>)?\s*Back<\/a>/);
    expect(out.match(/<h1/g)).toHaveLength(1);
    for (const s of ["TN-000028", "Pending Assignment", "High", "Laptop drops"]) expect(text()).toContain(s);
  });
  it("shows the steps and marks the current one", () => {
    expect(html()).toMatch(/<ol aria-label="Progress"/);
    expect(html()).toMatch(/aria-current="step"[^]*?IT Help Desk works on it/);
    expect(text()).toContain("With Maya");
  });
  it("shows the details of the reference, with words for empty values", () => {
    for (const s of ["Category", "Hardware Request", "Sub-category", "Laptop", "Requester", "Rita", "Approver", "Maya", "Assignee", "Waiting to be picked up", "Group", "Created", "07 Dec 2026, 03:28 PM IST", "Updated", "08 Dec 2026, 10:18 PM IST"]) expect(text()).toContain(s);
    const none = text(detail({ approver: null, subCategory: null, assignee: { name: "Ivan" } }));
    expect(none).toContain("Not needed");
    expect(none).toContain("Ivan");
    expect(none).not.toContain("Waiting to be picked up");
  });
  it("keeps the line breaks of the description, and shows the extra fields", () => {
    expect(html()).toMatch(/whitespace-pre-wrap[^>]*>Line one\nLine two</);
    expect(text()).toContain("Additional details");
    expect(text()).toContain("Because");
    expect(text(detail({}, { fields: [] }))).not.toContain("Additional details");
  });
  it("shows the history in order with the time", () => {
    const out = text();
    expect(out.indexOf("Rita submitted the request")).toBeGreaterThan(-1);
    expect(out.indexOf("Rita submitted the request")).toBeLessThan(out.indexOf("Maya approved the request"));
  });
  it("never treats ticket text as HTML", () => {
    expect(html(detail({ title: "<img src=x>", description: "<script>1</script>" }))).not.toMatch(/<img|<script/);
  });
});

describe("TicketDetailView: for the approver", () => {
  it("shows the three decisions only to a person who can decide", () => {
    const out = text(detail({ status: "WAITING_FOR_APPROVAL" }, { canDecide: true, backTo: "/approvals" }));
    for (const label of ["Approve", "Request changes", "Reject"]) expect(out).toContain(`|${label}|`);
    expect(text()).not.toContain("|Approve|");
  });
  it("goes back to the inbox for the approver", () => {
    expect(html(detail({}, { backTo: "/approvals" }))).toMatch(/href="\/approvals"[^>]*>(<svg[^]*?<\/svg>)?\s*Back/);
  });
});
