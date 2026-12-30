import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewRequestFields } from "@/features/tickets/components/new-request-fields";
import { emptyDraft, type Draft, type FormCategory } from "@/features/tickets/lib/new-request";
import { CATALOG } from "@/features/catalog/server/catalog-data";

const catalog: FormCategory[] = CATALOG.map(({ key, name, icon, needsApproval, subCategories, fields }) => ({ key, name, icon, needsApproval, subCategories, fields }));
const html = (over: Partial<Draft> = {}, errors: Record<string, string[]> = {}) =>
  renderToStaticMarkup(<NewRequestFields catalog={catalog} draft={{ ...emptyDraft(), ...over }} errors={errors} onChange={() => {}} />);
const control = (markup: string, name: string) => markup.match(new RegExp(`<(input|select|textarea)[^>]*name="${name}"[^>]*>`, "g")) ?? [];

describe("NewRequestFields", () => {
  it("shows a tile for each of the 7 request types, as one radio group", () => {
    const out = html();
    expect(control(out, "categoryKey")).toHaveLength(7);
    for (const c of catalog) expect(out).toContain(c.name.replaceAll("&", "&amp;"));
  });
  it.each(catalog.map((c) => [c.key, c] as const))("shows the right sub-categories and fields for %s", (key, category) => {
    const out = html({ categoryKey: key });
    expect(control(out, "subCategoryKey")).toHaveLength(category.subCategories.length);
    const shown = [...out.matchAll(/name="extra\.([A-Za-z0-9]+)"/g)].map((m) => m[1]);
    expect(shown).toEqual(category.fields.map((f) => f.key));
  });
  it("shows no sub-categories and no extra fields before a type is chosen", () => {
    expect(control(html(), "subCategoryKey")).toHaveLength(0);
    expect(html()).not.toContain('name="extra.');
  });
  it("draws each kind of field with its own control", () => {
    const out = html({ categoryKey: "hardware" });
    expect(control(out, "extra.itemName")[0]).toMatch(/^<input/);
    expect(control(out, "extra.justification")[0]).toMatch(/^<textarea/);
    expect(control(out, "extra.urgency")[0]).toMatch(/^<select/);
  });
  it("says that approval is needed only for the types that need it", () => {
    expect(html({ categoryKey: "hardware" })).toContain("needs approval");
    expect(html({ categoryKey: "vpn" })).not.toContain("needs approval");
  });
  it("shows the draft values, with medium priority and the default of a select", () => {
    const out = html({ categoryKey: "hardware", subCategoryKey: "laptop", title: "My title", description: "My text", extra: { itemName: "screen" } });
    expect(out).toContain('value="My title"');
    expect(out).toContain(">My text</textarea>");
    expect(out).toContain('value="screen"');
    expect(control(out, "categoryKey").find((t) => t.includes('value="hardware"'))).toContain("checked");
    expect(control(out, "subCategoryKey").find((t) => t.includes('value="laptop"'))).toContain("checked");
    expect(control(out, "priority").find((t) => t.includes('value="MEDIUM"'))).toContain("checked");
    expect(out).toMatch(/<option value="standard" selected="">/);
  });
  it("puts each error next to its field and links it to the field", () => {
    const out = html({ categoryKey: "hardware" }, {
      categoryKey: ["E-cat"], subCategoryKey: ["E-sub"], title: ["E-title"], description: ["E-desc"], priority: ["E-pri"], "extra.justification": ["E-just"],
    });
    for (const text of ["E-cat", "E-sub", "E-title", "E-desc", "E-pri", "E-just"]) expect(out.split(text)).toHaveLength(2);
    expect(control(out, "title")[0]).toContain('aria-invalid="true"');
    expect(control(out, "title")[0]).toContain('aria-describedby="new-title-error"');
    expect(out).toContain('id="new-title-error"');
    expect(control(out, "extra.justification")[0]).toContain('aria-invalid="true"');
    expect(control(out, "extra.itemName")[0]).not.toContain('aria-invalid="');
  });
});
