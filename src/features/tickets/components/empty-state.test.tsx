import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyState } from "@/features/tickets/components/empty-state";

describe("EmptyState", () => {
  it("tells a new user there is nothing yet, and offers the form", () => {
    const out = renderToStaticMarkup(<EmptyState filtered={false} />);
    expect(out).toContain("No requests yet");
    expect(out).toContain('href="/tickets/new"');
    expect(out).toContain("New request");
  });

  it("tells a user with filters that nothing matches, and offers to clear them", () => {
    const out = renderToStaticMarkup(<EmptyState filtered />);
    expect(out).toContain("No requests match");
    expect(out).toContain('href="/"');
    expect(out).toContain("Clear filters");
    expect(out).not.toContain("/tickets/new");
  });
});
