import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatCard } from "@/features/tickets/components/stat-card";

describe("StatCard", () => {
  it("shows the number and the label", () => {
    const html = renderToStaticMarkup(<StatCard label="Waiting on approval" value={3} tone="yellow" icon={<i data-test="icon" />} />);
    expect(html).toContain(">3<");
    expect(html).toContain("Waiting on approval");
    expect(html).toContain('data-test="icon"');
  });

  it("shows zero as 0 (not as an empty card)", () => {
    expect(renderToStaticMarkup(<StatCard label="Resolved" value={0} tone="green" icon={null} />)).toContain(">0<");
  });

  it.each([["yellow", "bg-pill-yellow/15"], ["purple", "bg-pill-purple/15"], ["green", "bg-pill-green/15"]] as const)("colors the icon tile %s", (tone, cls) => {
    expect(renderToStaticMarkup(<StatCard label="x" value={1} tone={tone} icon={null} />)).toContain(cls);
  });

  it("reads as one sentence for a screen reader: the number first, then the label", () => {
    const html = renderToStaticMarkup(<StatCard label="Resolved" value={7} tone="green" icon={null} />);
    expect(html.indexOf(">7<")).toBeLessThan(html.indexOf("Resolved"));
  });
});
