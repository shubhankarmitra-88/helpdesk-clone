import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Pagination } from "@/features/tickets/components/pagination";

const html = (props: Partial<Parameters<typeof Pagination>[0]> = {}) =>
  renderToStaticMarkup(<Pagination range={{ from: 1, to: 20, total: 57 }} page={1} prevHref={null} nextHref="/?cursor=abc" {...props} />);

describe("Pagination", () => {
  it("says which requests are shown, with an en dash", () => {
    const out = html({ range: { from: 21, to: 40, total: 57 }, page: 2, prevHref: "/", nextHref: "/?cursor=x" });
    expect(out).toContain("Showing");
    expect(out).toContain(">21–40<");
    expect(out).toContain(">57<");
  });

  it("says '1–1 of 1' for one request (the reference does)", () => {
    const out = html({ range: { from: 1, to: 1, total: 1 }, nextHref: null });
    expect(out).toContain(">1–1<");
  });

  it("shows the page number", () => {
    expect(html({ page: 3 })).toContain("Page 3");
  });

  it("links Prev and Next when there are such pages", () => {
    const out = html({ page: 2, prevHref: "/?status=DONE", nextHref: "/?status=DONE&cursor=abc" });
    expect(out).toContain('href="/?status=DONE"');
    expect(out).toContain('href="/?status=DONE&amp;cursor=abc"');
  });

  it("shows Prev as disabled (not a link) on page 1", () => {
    const out = html({ prevHref: null });
    expect(out).toMatch(/<span[^>]*aria-disabled="true"[^>]*>[^]*Prev/);
    expect(out.match(/<a /g)).toHaveLength(1); // only Next is a link
  });

  it("shows Next as disabled on the last page", () => {
    const out = html({ prevHref: "/", nextHref: null });
    expect(out).toMatch(/<span[^>]*aria-disabled="true"[^>]*>[^]*Next/);
    expect(out.match(/<a /g)).toHaveLength(1);
  });

  it("has no links at all when there is only one page", () => {
    expect(html({ prevHref: null, nextHref: null }).match(/<a /g)).toBeNull();
  });

  it("is a navigation landmark with a name", () => {
    expect(html()).toContain('<nav aria-label="Pagination"');
  });
});
