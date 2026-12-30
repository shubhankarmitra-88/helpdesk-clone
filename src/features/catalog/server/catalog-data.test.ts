import { describe, expect, it } from "vitest";
import { CATALOG } from "@/features/catalog/server/catalog-data";
import { parseFieldSchema } from "@/features/catalog/server/field-schema";

// Written by hand from docs/product/PRD.md §3.6 (what the reference site showed), not from the data.
const expected = [
  { key: "hardware", name: "Hardware Request", approval: true, group: "IT Help Desk", subs: ["Headset", "Keyboard / Mouse", "Laptop", "Monitor", "Other Peripheral"], fields: ["itemName", "justification", "urgency"] },
  { key: "software", name: "Software / License Request", approval: true, group: "IT Help Desk", subs: ["License Renewal", "New Software License", "Plugin / Extension", "SaaS Subscription"], fields: ["software", "licenseType", "why"] },
  { key: "access", name: "System / Tool Access", approval: true, group: "IT Help Desk", subs: ["Cloud Access", "GitHub / GitLab", "Internal Tooling", "Production DB", "VPN Profile"], fields: ["system", "accessLevel", "justification"] },
  { key: "vpn", name: "VPN / Network", approval: false, group: "IT Help Desk", subs: ["Bandwidth", "Connectivity", "VPN Disconnect Issue", "VPN Setup", "WiFi"], fields: [] },
  { key: "troubleshoot", name: "IT Troubleshoot", approval: false, group: "IT Help Desk", subs: ["Crash / BSOD", "Driver Issue", "Email Client", "Laptop Slow", "Peripherals"], fields: [] },
  { key: "account", name: "Account / Password", approval: false, group: "IT Help Desk", subs: ["Account Locked", "MFA / 2FA", "Password Reset", "SSO Issue"], fields: [] },
  { key: "other", name: "Other", approval: false, group: "HR", subs: [], fields: [] },
];

describe("the catalog data", () => {
  it("has the seven categories of the reference site, in its order", () => {
    expect(CATALOG.map((c) => c.name)).toEqual(expected.map((e) => e.name));
    expect(CATALOG.map((c) => c.key)).toEqual(expected.map((e) => e.key));
  });

  it.each(expected)("$name matches the reference", (e) => {
    const c = CATALOG.find((x) => x.key === e.key)!;
    expect(c.needsApproval).toBe(e.approval);
    expect(c.group).toBe(e.group);
    expect(c.subCategories.map((s) => s.name)).toEqual(e.subs);
    expect(c.fields.map((f) => f.key)).toEqual(e.fields);
  });

  it("asks for approval for exactly Hardware, Software and Access", () => {
    expect(CATALOG.filter((c) => c.needsApproval).map((c) => c.key)).toEqual(["hardware", "software", "access"]);
  });

  it("sends Other to HR and every other category to the IT Help Desk", () => {
    expect(CATALOG.filter((c) => c.group === "HR").map((c) => c.key)).toEqual(["other"]);
    expect(CATALOG.filter((c) => c.group === "IT Help Desk")).toHaveLength(6);
  });

  it("has the field details of the reference form", () => {
    const f = (cat: string, key: string) => CATALOG.find((c) => c.key === cat)!.fields.find((x) => x.key === key)!;
    expect(f("hardware", "itemName")).toMatchObject({ type: "text", required: false, maxLength: 120 });
    expect(f("hardware", "justification")).toMatchObject({ type: "textarea", required: true, maxLength: 9900 });
    expect(f("hardware", "urgency")).toMatchObject({ type: "select", required: true, defaultValue: "standard" });
    expect(f("software", "licenseType")).toMatchObject({ type: "select", required: false });
    expect(f("software", "why")).toMatchObject({ type: "textarea", required: true, maxLength: 9900 });
    expect(f("access", "accessLevel")).toMatchObject({ type: "select", required: false });
    expect(f("access", "justification")).toMatchObject({ required: true, maxLength: 9900 });
    const options = (cat: string, key: string) => (f(cat, key) as { options: { label: string }[] }).options.map((o) => o.label);
    expect(options("hardware", "urgency")).toEqual(["Standard", "Expedited"]);
    expect(options("software", "licenseType")).toEqual(["Personal", "Team", "Floating"]);
    expect(options("access", "accessLevel")).toEqual(["Read-only", "Read/Write", "Admin"]);
  });

  it("has valid field schemas (the same validator that guards the database)", () => {
    for (const c of CATALOG) expect(() => parseFieldSchema(c.fields), c.key).not.toThrow();
  });

  it("has unique keys and names, and positions that increase", () => {
    expect(new Set(CATALOG.map((c) => c.key)).size).toBe(CATALOG.length);
    expect(new Set(CATALOG.map((c) => c.name)).size).toBe(CATALOG.length);
    const positions = CATALOG.map((c) => c.position);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(new Set(positions).size).toBe(positions.length);
  });

  it("has sub-category keys that are lowercase slugs and unique inside a category", () => {
    for (const c of CATALOG) {
      const keys = c.subCategories.map((s) => s.key);
      expect(new Set(keys).size, c.key).toBe(keys.length);
      for (const k of keys) expect(k).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.key).toMatch(/^[a-z]+$/);
    }
  });

  it("has an icon for every category", () => {
    for (const c of CATALOG) expect(c.icon).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});
