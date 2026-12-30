import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let path = "/";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
const { NavLink } = await import("@/shared/layout/nav-link");

const current = (at: string, href: "/" | "/approvals" | "/queue") => {
  path = at;
  return renderToStaticMarkup(<NavLink href={href}>x</NavLink>).includes('aria-current="page"');
};

describe("NavLink", () => {
  it("marks My Tickets on the home page and on a ticket", () => {
    expect(current("/", "/")).toBe(true);
    expect(current("/tickets/TN-000001", "/")).toBe(true);
    expect(current("/tickets/new", "/")).toBe(false);
    expect(current("/approvals", "/")).toBe(false);
  });
  it("marks Approvals on the inbox only", () => {
    expect(current("/approvals", "/approvals")).toBe(true);
    expect(current("/", "/approvals")).toBe(false);
    expect(current("/tickets/TN-000001", "/approvals")).toBe(false);
  });
  it("marks Queue on the queue only", () => {
    expect(current("/queue", "/queue")).toBe(true);
    expect(current("/queue", "/")).toBe(false);
    expect(current("/tickets/TN-000001", "/queue")).toBe(false);
  });
});
