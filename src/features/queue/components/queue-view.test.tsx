import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { QueueView } from "@/features/queue/components/queue-view";
import type { QueueItemDto } from "@/features/queue/server/service";

const item = (n: number, assignee: string | null): QueueItemDto => ({
  code: `TN-00000${n}`, title: `Request ${n}`, priority: "HIGH", status: assignee ? "ASSIGNED" : "PENDING_ASSIGNMENT",
  category: { key: "vpn", name: "VPN / Network" }, requester: { name: "Rita" }, assignee: assignee ? { name: assignee } : null, routedAt: "2026-12-08T16:48:00.000Z",
});
const html = (items: QueueItemDto[], nextCursor: string | null = null, paged = false) => renderToStaticMarkup(<QueueView items={items} nextCursor={nextCursor} paged={paged} />);

describe("QueueView", () => {
  it("lists each request with a link, the requester, the type, who has it, and its status and priority", () => {
    const out = html([item(1, null), item(2, "Ira")]);
    for (const s of ['href="/tickets/TN-000001"', "Request 1", "Rita", "VPN / Network", "Not picked up", "with Ira", "High", "Pending Assignment", "Assigned", "08 Dec 2026, 10:18 PM IST"]) expect(out).toContain(s);
  });
  it("says when the queue is empty", () => {
    expect(html([])).toContain("No open requests for your team.");
  });
  it("links to the next and the first page only when there is one", () => {
    expect(html([item(1, null)], "abc")).toContain('href="/queue?cursor=abc"');
    expect(html([item(1, null)])).not.toContain("cursor=");
    expect(html([item(1, null)])).not.toContain("First page");
    expect(html([item(1, null)], null, true)).toMatch(/href="\/queue"[^>]*>First page/);
  });
});
