import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TicketRow } from "@/features/tickets/components/ticket-row";
import type { TicketSummaryDto } from "@/features/tickets/server/dto";

const ticket: TicketSummaryDto = {
  code: "TN-000028", title: "Laptop network disconnections and AI harness performance issues", priority: "HIGH", status: "PENDING_ASSIGNMENT",
  category: { key: "hardware", name: "Hardware Request" }, subCategory: { key: "laptop", name: "Laptop" },
  createdAt: "2026-12-07T09:58:00.000Z", updatedAt: "2026-12-08T16:48:00.000Z", stepEnteredAt: "2026-12-08T16:48:00.000Z",
  group: { name: "IT Help Desk" }, approver: { name: "Maya Manager" }, assignee: null,
};
const html = (t: Partial<TicketSummaryDto> = {}, icon = "laptop") => renderToStaticMarkup(<TicketRow ticket={{ ...ticket, ...t }} icon={icon} />);

describe("TicketRow", () => {
  it("is one link to the ticket page", () => {
    const out = html();
    expect(out.match(/<a /g)).toHaveLength(1);
    expect(out).toContain('href="/tickets/TN-000028"');
  });

  it("shows the title, the ticket number, the line under the title, the priority and the status", () => {
    const out = html();
    expect(out).toContain("Laptop network disconnections and AI harness performance issues");
    expect(out).toContain("TN-000028");
    expect(out).toContain("With IT Help Desk, awaiting resolver");
    expect(out).toContain(">High<");
    expect(out).toContain(">Pending Assignment<");
  });

  it("colors the badges like the reference: High is red, Pending Assignment is yellow", () => {
    const out = html();
    expect(out).toMatch(/text-pill-red[^>]*>High</);
    expect(out).toMatch(/text-pill-yellow[^>]*>Pending Assignment</);
  });

  it("uses the icon of the request type", () => {
    expect(html({}, "wifi")).toContain("lucide-wifi");
  });

  it("writes the ticket number in the accent color, and truncates a long title instead of breaking the layout", () => {
    const out = html();
    expect(out).toMatch(/text-orange-deep[^>]*>TN-000028</);
    expect(out).toMatch(/truncate[^>]*>Laptop network/);
  });

  it("shows other states with their own words", () => {
    expect(html({ status: "WAITING_FOR_APPROVAL" })).toContain("Waiting for Maya Manager to approve");
    expect(html({ status: "REJECTED" })).toContain(">Rejected<");
    expect(html({ status: "WITHDRAWN" })).toMatch(/bg-muted text-muted-foreground[^>]*>Withdrawn</);
  });

  it("escapes the title, so a title with markup is text (no script runs)", () => {
    const out = html({ title: '<img src=x onerror="alert(1)"><script>alert(2)</script>' });
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;img");
  });

  it("escapes names of people in the line under the title", () => {
    const out = html({ status: "WAITING_FOR_APPROVAL", approver: { name: '"><b>x</b>' } });
    expect(out).not.toContain("<b>x");
  });

  it("goes to the right ticket even when the code has odd characters (it is encoded in the address)", () => {
    expect(html({ code: "TN-000028/../x" })).toContain('href="/tickets/TN-000028%2F..%2Fx"');
  });
});
