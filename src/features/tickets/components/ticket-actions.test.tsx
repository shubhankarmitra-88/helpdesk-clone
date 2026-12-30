import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { TicketDto } from "@/features/tickets/server/dto";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
const { TicketActions, EditFields, editBody, startValues } = await import("@/features/tickets/components/ticket-actions");

const fields = [
  { key: "itemName", label: "Item name", type: "text" as const, required: false, maxLength: 120 },
  { key: "urgency", label: "Urgency", type: "select" as const, required: true, options: [{ value: "standard", label: "Standard" }], defaultValue: "standard" },
];
const ticket = { code: "TN-000001", version: 3, status: "PENDING_ASSIGNMENT", title: "Old", description: "Text", extra: { gone: "x" } } as unknown as TicketDto;
const html = (props: Partial<React.ComponentProps<typeof TicketActions>> = {}) =>
  renderToStaticMarkup(<TicketActions ticket={ticket} fields={fields} canEdit canWithdraw {...props} />);

describe("TicketActions", () => {
  it("shows only the actions that are allowed", () => {
    expect(html()).toContain(">Edit<");
    expect(html()).toContain(">Withdraw request<");
    expect(html({ canEdit: false })).not.toContain(">Edit<");
    expect(html({ canWithdraw: false })).not.toContain("Withdraw");
    expect(html({ canEdit: false, canWithdraw: false })).toBe("");
  });
  it("says that an edit of a returned request sends it again", () => {
    expect(html({ ticket: { ...ticket, status: "NEEDS_CHANGES" } })).toContain(">Edit and send again<");
  });
  it("starts the edit form with the stored values and shows errors at their fields", () => {
    const values = startValues(ticket);
    const out = renderToStaticMarkup(<EditFields values={values} fields={fields} errors={{ title: ["E-title"] }} onChange={() => {}} />);
    expect(out).toContain('value="Old"');
    expect(out).toContain(">Text</textarea>");
    expect(out).toContain('name="extra.itemName"');
    expect(out).toContain("E-title");
    expect(out).toContain('id="edit-title"');
    expect(out).toContain('id="edit-extra-itemName"');
    expect(out).not.toContain('name="categoryKey"');
    expect(out).not.toContain('name="priority"');
  });
  it("sends the fields of the type only, with the version of the page", () => {
    expect(editBody(ticket, fields, { title: "New", description: "Text", extra: { gone: "x" } })).toEqual({ title: "New", description: "Text", extra: { urgency: "standard" }, expectedVersion: 3 });
  });
});
