import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InboxView } from "@/features/approvals/components/inbox-view";
import type { ApprovalItemDto } from "@/features/approvals/server/dto";

const item = (n: number): ApprovalItemDto => ({
  code: `TN-00000${n}`, title: `Request ${n}`, priority: "HIGH", category: { key: "hardware", name: "Hardware Request" }, subCategory: null,
  requester: { name: "Rita" }, createdAt: "2026-12-07T09:58:00.000Z", waitingSince: "2026-12-08T16:48:00.000Z",
});
const html = (items: ApprovalItemDto[], nextCursor: string | null = null, paged = false) => renderToStaticMarkup(<InboxView items={items} nextCursor={nextCursor} paged={paged} />);

describe("InboxView", () => {
  it("lists each request with a link, who asked, the type, the priority and since when it waits", () => {
    const out = html([item(1), item(2)]);
    expect(out.match(/<li/g)).toHaveLength(2);
    for (const s of ['href="/tickets/TN-000001"', "Request 1", "Rita", "Hardware Request", "High", "08 Dec 2026, 10:18 PM IST"]) expect(out).toContain(s);
  });
  it("says when nothing waits", () => {
    expect(html([])).toContain("Nothing is waiting for your approval.");
  });
  it("links to the next page and back to the first one, only when there is one", () => {
    expect(html([item(1)], "abc")).toContain('href="/approvals?cursor=abc"');
    expect(html([item(1)])).not.toContain("cursor=");
    expect(html([item(1)])).not.toContain("First page");
    expect(html([item(1)], null, true)).toMatch(/href="\/approvals"[^>]*>First page/);
  });
});
