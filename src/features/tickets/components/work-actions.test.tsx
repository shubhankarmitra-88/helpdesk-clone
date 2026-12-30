import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { WorkActions } = await import("@/features/tickets/components/work-actions");

const off = { code: "TN-000001", version: 2, canPickUp: false, canStart: false, canResolve: false, canClose: false, assignees: [] };
const html = (over: Partial<React.ComponentProps<typeof WorkActions>>) => renderToStaticMarkup(<WorkActions {...off} {...over} />);

describe("WorkActions", () => {
  it("is nothing when nothing is allowed", () => {
    expect(html({})).toBe("");
  });
  it.each([
    ["canPickUp", "Pick up"],
    ["canStart", "Start work"],
    ["canResolve", "Mark resolved"],
    ["canClose", "Yes, it is fixed"],
  ] as const)("%s shows only %s", (flag, label) => {
    const out = html({ [flag]: true });
    expect(out.match(/<button/g)).toHaveLength(1);
    expect(out).toContain(`>${label}<`);
  });
  it("offers the people of the group to a lead", () => {
    const out = html({ assignees: [{ id: "u1", name: "Ira" }] });
    expect(out).toContain('value="u1"');
    expect(out).toContain(">Ira<");
    expect(out).toContain(">Assign<");
    expect(out).toMatch(/<label[^>]*for="assignee"/);
  });
});
