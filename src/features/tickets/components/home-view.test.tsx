import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { HomeData } from "@/features/tickets/server/home";
import type { TicketSummaryDto } from "@/features/tickets/server/dto";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
const { HomeView } = await import("@/features/tickets/components/home-view");

const line = (n: number, over: Partial<TicketSummaryDto> = {}): TicketSummaryDto => ({
  code: `TN-${String(n).padStart(6, "0")}`, title: `Request number ${n}`, priority: "MEDIUM", status: "PENDING_ASSIGNMENT",
  category: { key: "hardware", name: "Hardware Request" }, subCategory: null,
  createdAt: "2026-12-07T09:58:00.000Z", updatedAt: "2026-12-07T09:58:00.000Z", stepEnteredAt: "2026-12-07T09:58:00.000Z",
  group: { name: "IT Help Desk" }, approver: null, assignee: null, ...over,
});
const categories = [{ key: "hardware", name: "Hardware Request", icon: "laptop" }, { key: "vpn", name: "VPN & Network", icon: "wifi" }];
const data = (over: Partial<HomeData> = {}): HomeData => ({
  state: { filters: {}, trail: [] }, tickets: [line(2), line(1)], total: 2, nextCursor: null,
  stats: { waitingForApproval: 0, beingWorked: 2, resolved: 0 }, categories, ...over,
});
const html = (d: HomeData = data(), firstName = "Shubhankar") => renderToStaticMarkup(<HomeView firstName={firstName} data={d} />);

describe("HomeView: the header", () => {
  it("greets the user by first name, under one h1, with the line from the reference", () => {
    const out = html();
    expect(out.match(/<h1/g)).toHaveLength(1);
    expect(out).toMatch(/<h1[^>]*>Hello, Shubhankar<\/h1>/);
    expect(out).toContain("Here&#x27;s everything you&#x27;ve raised");
  });

  it("escapes the name", () => {
    const out = html(data(), "<img src=x>");
    expect(out).not.toContain("<img");
  });
});

describe("HomeView: the three cards", () => {
  it("shows the three cards of the reference, in order, with their numbers", () => {
    const out = html(data({ stats: { waitingForApproval: 4, beingWorked: 5, resolved: 6 } }));
    const at = (label: string) => out.indexOf(label);
    expect(at("Waiting on approval")).toBeGreaterThan(-1);
    expect(at("Waiting on approval")).toBeLessThan(at("Being worked on"));
    expect(at("Being worked on")).toBeLessThan(at("Resolved"));
    for (const n of [4, 5, 6]) expect(out).toContain(`>${n}<`);
  });

  it("uses the icons and colors of the reference: clock yellow, gear purple, check green (each on its own card)", () => {
    const out = html(data({ tickets: [], total: 0 })); // no rows, so no other badge has these colors
    expect(out).toMatch(/bg-pill-yellow\/15[^]*?lucide-clock[^]*?Waiting on approval/);
    expect(out).toMatch(/Waiting on approval[^]*?bg-pill-purple\/15[^]*?lucide-settings[^]*?Being worked on/);
    expect(out).toMatch(/Being worked on[^]*?bg-pill-green\/15[^]*?lucide-circle-check[^]*?Resolved/);
  });

  it("is a labelled section", () => {
    expect(html()).toContain('<section aria-label="Summary"');
  });
});

describe("HomeView: the list", () => {
  it("shows one row per request, newest first as given, each a link", () => {
    const out = html();
    expect(out.match(/href="\/tickets\/TN-/g)).toHaveLength(2);
    expect(out.indexOf("Request number 2")).toBeLessThan(out.indexOf("Request number 1"));
  });

  it("gives each row the icon of its request type, and a plain icon for an unknown one", () => {
    const out = html(data({ tickets: [line(1, { category: { key: "vpn", name: "VPN & Network" } }), line(2, { category: { key: "gone", name: "Gone" } })] }));
    expect(out).toContain("lucide-wifi");
    expect(out).toContain("lucide-file-text");
  });

  it("has the filter bar above the list, with the categories", () => {
    const out = html();
    expect(out.indexOf("<form")).toBeLessThan(out.indexOf("Request number 2"));
    expect(out).toContain("Hardware Request</option>");
  });

  it("is a labelled list", () => {
    expect(html()).toContain('<ul aria-label="Your requests"');
  });
});

describe("HomeView: the footer", () => {
  it("shows '1–2 of 2' and no links when everything fits on one page", () => {
    const out = html();
    expect(out).toContain(">1–2<");
    expect(out).toContain("Page 1");
    expect(out).toMatch(/aria-disabled="true"[^>]*>[^]*Prev/);
    expect(out).toMatch(/aria-disabled="true"[^>]*>[^]*Next/);
  });

  it("links Next with the cursor, keeping the filters, when there is another page", () => {
    const out = html(data({ state: { filters: { status: "PENDING_ASSIGNMENT", search: "req" }, trail: [] }, total: 45, nextCursor: "CUR1" }));
    expect(out).toContain('href="/?status=PENDING_ASSIGNMENT&amp;q=req&amp;cursor=CUR1"');
    expect(out).toContain(">1–2<");
    expect(out).toContain(">45<");
  });

  it("on page 2 links Prev back to page 1 and Next to page 3 (with the trail)", () => {
    const out = html(data({ state: { filters: {}, cursor: "CUR1", trail: [] }, total: 45, nextCursor: "CUR2" }));
    expect(out).toContain("Page 2");
    expect(out).toContain('href="/"'); // Prev: page 1 has no cursor
    expect(out).toContain('href="/?cursor=CUR2&amp;trail=CUR1"');
    expect(out).toContain(">21–22<");
  });

  it("on page 3 links Prev to page 2", () => {
    const out = html(data({ state: { filters: {}, cursor: "CUR2", trail: ["CUR1"] }, total: 45, nextCursor: null }));
    expect(out).toContain("Page 3");
    expect(out).toContain('href="/?cursor=CUR1"');
  });
});

describe("HomeView: when there is nothing to list", () => {
  it("tells a user with no requests at all, and offers the form", () => {
    const out = html(data({ tickets: [], total: 0, stats: { waitingForApproval: 0, beingWorked: 0, resolved: 0 } }));
    expect(out).toContain("No requests yet");
    expect(out).toContain("/tickets/new");
    expect(out).not.toContain('aria-label="Pagination"');
  });

  it("tells a user whose filters match nothing, and offers to clear them", () => {
    const out = html(data({ tickets: [], total: 0, state: { filters: { search: "zzz" }, trail: [] } }));
    expect(out).toContain("No requests match");
    expect(out).toContain("Clear filters");
    expect(out).not.toContain('aria-label="Pagination"');
  });

  it("still shows the cards and the filter bar (the filters must stay reachable)", () => {
    const out = html(data({ tickets: [], total: 0, state: { filters: { search: "zzz" }, trail: [] } }));
    expect(out).toContain("Waiting on approval");
    expect(out).toContain('name="q"');
    expect(out).toContain('value="zzz"');
  });

  it("when the address points past the last page: says so and links to page 1 (with the same filters)", () => {
    const out = html(data({ tickets: [], total: 3, state: { filters: { status: "DONE" }, cursor: "OLD", trail: [] } }));
    expect(out).toContain("There are no requests on this page");
    expect(out).toContain('href="/?status=DONE"');
    expect(out).not.toContain("No requests yet");
  });
});

describe("HomeView: after a new request", () => {
  it("confirms the new ticket number, and only then", () => {
    expect(renderToStaticMarkup(<HomeView firstName="S" data={data()} createdCode="TN-000009" />)).toMatch(/role="status"[^>]*>[^<]*TN-000009/);
    expect(html()).not.toContain('role="status"');
  });
});
