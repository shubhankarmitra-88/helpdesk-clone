import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotificationList } from "@/features/notifications/components/notification-list";
import { ago, NOTIFICATION_TEXT } from "@/features/notifications/lib/text";

const NOW = new Date("2026-12-10T10:00:00.000Z");
const item = (over = {}) => ({ id: "n1", type: "RESOLVED" as const, code: "TN-000001", title: "<b>VPN</b>", createdAt: "2026-12-08T10:00:00.000Z", read: false, ...over });
const html = (items: ReturnType<typeof item>[]) => renderToStaticMarkup(<NotificationList items={items} now={NOW} onOpen={() => {}} />);

describe("NotificationList", () => {
  it("links to the request and says what happened and when, as text", () => {
    const out = html([item()]);
    for (const s of ['href="/tickets/TN-000001"', NOTIFICATION_TEXT.RESOLVED, "&lt;b&gt;VPN&lt;/b&gt;", "2 days ago", "Unread"]) expect(out).toContain(s);
    expect(html([item({ read: true })])).not.toContain("Unread");
  });
  it("says when there is nothing", () => {
    expect(html([])).toContain("Nothing new.");
  });
  it("writes time in plain words", () => {
    const at = (seconds: number) => ago(new Date(NOW.getTime() - seconds * 1000).toISOString(), NOW);
    expect([at(10), at(60), at(3600), at(86400), at(86400 * 40), at(-5)]).toEqual(["just now", "1 minute ago", "1 hour ago", "yesterday", "last month", "just now"]);
  });
});
