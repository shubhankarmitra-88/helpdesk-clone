import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CategoryIcon } from "@/features/tickets/components/category-icon";

describe("CategoryIcon (the icon name comes from the request type in the database)", () => {
  it.each([["laptop"], ["package"], ["key-round"], ["wifi"], ["wrench"], ["lock"], ["building-2"]])("draws %s", (name) => {
    expect(renderToStaticMarkup(<CategoryIcon name={name} />)).toContain(`lucide-${name}`);
  });

  it("draws a document icon for a name it does not know (a new request type must not break the page)", () => {
    expect(renderToStaticMarkup(<CategoryIcon name="made-up" />)).toContain("lucide-file-text");
    expect(renderToStaticMarkup(<CategoryIcon name="" />)).toContain("lucide-file-text");
  });

  it("does not look names up on the object prototype", () => {
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) expect(renderToStaticMarkup(<CategoryIcon name={name} />)).toContain("lucide-file-text");
  });

  it("is hidden from screen readers (the title next to it says the same) and takes a size", () => {
    const html = renderToStaticMarkup(<CategoryIcon name="laptop" size={20} />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('width="20"');
  });
});
