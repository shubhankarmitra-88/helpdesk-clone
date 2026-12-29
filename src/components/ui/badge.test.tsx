import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Badge } from "@/components/ui/badge";

describe("Badge", () => {
  it("renders its children in a span", () => {
    const html = renderToStaticMarkup(<Badge>High</Badge>);
    expect(html).toContain("<span");
    expect(html).toContain(">High<");
  });

  it("defaults to the yellow tone", () => {
    expect(renderToStaticMarkup(<Badge>x</Badge>)).toContain("text-pill-yellow");
  });

  it.each([
    ["red", "text-pill-red", "bg-pill-red/15"],
    ["green", "text-pill-green", "bg-pill-green/15"],
    ["purple", "text-pill-purple", "bg-pill-purple/15"],
    ["gray", "text-muted-foreground", "bg-muted"],
  ] as const)("applies the %s tone", (tone, text, bg) => {
    const html = renderToStaticMarkup(<Badge tone={tone}>x</Badge>);
    expect(html).toContain(text);
    expect(html).toContain(bg);
  });

  it("lets a custom className override a tone class", () => {
    const html = renderToStaticMarkup(<Badge tone="red" className="px-4">x</Badge>);
    expect(html).toContain("px-4");
    expect(html).not.toContain("px-2.5");
  });
});
