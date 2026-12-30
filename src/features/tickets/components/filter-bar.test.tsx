import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
// Only to look inside FilterForm (which handlers it attaches, and what its effect does): a fake ref and a recording effect.
const hooks = { ref: { current: null as unknown }, effects: [] as { run: () => void; deps: unknown[] }[] };
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useRef: () => hooks.ref,
  useEffect: (run: () => void, deps: unknown[]) => { hooks.effects.push({ run, deps }); },
}));
const { FilterBar } = await import("@/features/tickets/components/filter-bar");
const { FilterForm, handleFilterChange, handleFilterSubmit, syncFormValues } = await import("@/features/tickets/components/filter-form");

const categories = [{ key: "hardware", name: "Hardware Request" }, { key: "vpn", name: "VPN & Network" }];
const html = (filters = {}, cats = categories) => renderToStaticMarkup(<FilterBar categories={cats} filters={filters} />);
const selected = (out: string, name: string) => {
  const select = out.match(new RegExp(`<select[^>]*name="${name}"[^>]*>([^]*?)</select>`))![1];
  return select.match(/<option[^>]*selected=""[^>]*value="([^"]*)"|<option[^>]*value="([^"]*)"[^>]*selected=""/)?.slice(1).find((v) => v !== undefined);
};

beforeEach(() => {
  push.mockReset();
  hooks.ref.current = null;
  hooks.effects.length = 0;
});

describe("FilterBar: markup", () => {
  it("is a GET form to the home page that works without JavaScript, and a search landmark", () => {
    const out = html();
    expect(out).toMatch(/<form[^>]*action="\/"/);
    expect(out).toMatch(/<form[^>]*method="get"/);
    expect(out).toMatch(/<form[^>]*role="search"/);
  });

  it("has the three filters of the reference, each with a label", () => {
    const out = html();
    for (const [name, label] of [["status", "Status"], ["category", "Category"], ["priority", "Priority"]]) {
      expect(out).toMatch(new RegExp(`<label[^>]*for="filter-${name}"[^>]*>${label}</label>`));
      expect(out).toMatch(new RegExp(`<select[^>]*id="filter-${name}"[^>]*name="${name}"`));
    }
  });

  it("starts each select with the 'any' choice and an empty value", () => {
    const out = html();
    for (const text of ["Any status", "Any category", "Any priority"]) expect(out).toMatch(new RegExp(`<option[^>]*value=""[^>]*>${text}</option>`));
  });

  it("lists every status, the request types from the catalog, and the four priorities", () => {
    const out = html();
    for (const label of ["Waiting for Approval", "Needs Changes", "Approved", "Pending Assignment", "Assigned", "Being Worked On", "Resolved", "Done", "Withdrawn", "Rejected"]) expect(out).toContain(`>${label}</option>`);
    expect(out).toContain('<option value="hardware">Hardware Request</option>');
    expect(out).toContain("VPN &amp; Network</option>");
    for (const label of ["Low", "Medium", "High", "Critical"]) expect(out).toContain(`>${label}</option>`);
    expect((out.match(/<option value="[A-Z_]+"/g) ?? []).length).toBe(14); // 10 statuses + 4 priorities
  });

  it("marks the chosen values as selected", () => {
    const out = html({ status: "DONE", category: "vpn", priority: "HIGH" });
    expect(selected(out, "status")).toBe("DONE");
    expect(selected(out, "category")).toBe("vpn");
    expect(selected(out, "priority")).toBe("HIGH");
  });

  it("selects 'any' when nothing is chosen", () => {
    const out = html();
    expect(selected(out, "status") ?? "").toBe("");
  });

  it("keeps a filter by a request type that is not in the list any more (it was switched off) visible, so the filter is not hidden", () => {
    const out = html({ category: "old-type" });
    expect(selected(out, "category")).toBe("old-type");
    expect(out).toContain(">old-type</option>");
  });

  it("lists a request type once, also when it is the chosen one (no duplicate option)", () => {
    const out = html({ category: "vpn" });
    expect(out.match(/value="vpn"/g)).toHaveLength(1);
    expect(out.match(/value="hardware"/g)).toHaveLength(1);
  });

  it("has a search box with the current text, a limit of 100 characters and a button", () => {
    const out = html({ search: "wifi" });
    expect(out).toMatch(/<input[^>]*type="search"[^>]*name="q"/);
    expect(out).toContain('value="wifi"');
    expect(out).toContain('maxLength="100"');
    expect(out).toMatch(/<label[^>]*for="filter-q"[^>]*>Search<\/label>/);
    expect(out).toMatch(/<button[^>]*type="submit"/);
  });

  it("escapes the search text (no markup gets through, also not out of the attribute)", () => {
    const out = html({ search: '"><script>alert(1)</script>' });
    expect(out).not.toContain("<script");
    expect(out).toContain("&quot;&gt;&lt;script&gt;");
  });

  it("offers 'Clear filters' only when a filter or a search is active", () => {
    expect(html()).not.toContain("Clear filters");
    for (const filters of [{ status: "DONE" }, { category: "vpn" }, { priority: "LOW" }, { search: "x" }]) expect(html(filters), JSON.stringify(filters)).toMatch(/<a[^>]*href="\/"[^>]*>Clear filters<\/a>/);
  });

  it("does not send the page or the cursor (changing a filter starts again at page 1)", () => {
    const out = html({ status: "DONE" });
    expect(out).not.toContain('name="cursor"');
    expect(out).not.toContain('name="trail"');
  });
});

describe("FilterForm: behavior", () => {
  const router = { push };
  const stubFormData = () => vi.stubGlobal("FormData", class { constructor(public f: { values: Record<string, string> }) {} [Symbol.iterator]() { return Object.entries(this.f.values)[Symbol.iterator](); } });

  it("submits the form when a SELECT changes", () => {
    const requestSubmit = vi.fn();
    handleFilterChange({ target: { tagName: "SELECT" }, currentTarget: { requestSubmit } });
    expect(requestSubmit).toHaveBeenCalledTimes(1);
  });

  it("does NOT submit when the search text changes (typing must not reload on every key)", () => {
    const requestSubmit = vi.fn();
    handleFilterChange({ target: { tagName: "INPUT" }, currentTarget: { requestSubmit } });
    expect(requestSubmit).not.toHaveBeenCalled();
  });

  it("on submit: stops the browser, drops empty fields, and goes to the clean address", () => {
    stubFormData();
    const preventDefault = vi.fn();
    handleFilterSubmit(router, { preventDefault, currentTarget: { values: { status: "DONE", category: "", priority: "", q: "  wifi  " } } as never });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/?status=DONE&q=wifi");
    vi.unstubAllGlobals();
  });

  it("on submit with everything empty: goes to /", () => {
    stubFormData();
    handleFilterSubmit(router, { preventDefault: vi.fn(), currentTarget: { values: { status: "", category: "", priority: "", q: "" } } as never });
    expect(push).toHaveBeenCalledWith("/");
    vi.unstubAllGlobals();
  });

  it("is a form with the given attributes and children, and its handlers are wired", () => {
    const out = renderToStaticMarkup(<FilterForm values={{ status: "", category: "", priority: "", q: "" }} action="/" method="get" role="search"><span>inside</span></FilterForm>);
    expect(out).toMatch(/^<form [^>]*>\s*<span>inside<\/span><\/form>$/);
    for (const attribute of ['action="/"', 'method="get"', 'role="search"']) expect(out).toContain(attribute);
    expect(out).not.toContain("values="); // the 'values' prop is for the component, not for the page
  });
});

describe("FilterForm: wiring", () => {
  const values = { status: "DONE", category: "vpn", priority: "LOW", q: "wifi" };
  const render = () => FilterForm({ values, children: null, action: "/" }) as unknown as { props: Record<string, unknown> };

  it("attaches the change and submit handlers to the form, and passes the other props on, but not 'values'", () => {
    const { props } = render();
    expect(props.onChange).toBe(handleFilterChange);
    expect(typeof props.onSubmit).toBe("function");
    expect(props.action).toBe("/");
    expect(props).not.toHaveProperty("values");
    expect(props.ref).toBe(hooks.ref);
  });

  it("submit goes through the router of the app", () => {
    vi.stubGlobal("FormData", class { constructor(public f: { values: Record<string, string> }) {} [Symbol.iterator]() { return Object.entries(this.f.values)[Symbol.iterator](); } });
    (render().props.onSubmit as (e: unknown) => void)({ preventDefault: vi.fn(), currentTarget: { values: { status: "DONE" } } });
    expect(push).toHaveBeenCalledWith("/?status=DONE");
    vi.unstubAllGlobals();
  });

  it("runs an effect that copies the filters of the address into the fields, and depends on each of the four values", () => {
    render();
    expect(hooks.effects).toHaveLength(1);
    expect(hooks.effects[0].deps).toEqual(["DONE", "vpn", "LOW", "wifi"]);
    const field = { value: "old" };
    hooks.ref.current = { elements: { namedItem: (n: string) => (n === "q" ? field : null) } };
    hooks.effects[0].run();
    expect(field.value).toBe("wifi");
  });

  it("the effect does nothing before the form exists", () => {
    render();
    hooks.ref.current = null;
    expect(() => hooks.effects[0].run()).not.toThrow();
  });
});

describe("syncFormValues (after the address changes, the fields show the filters of the address)", () => {
  const fakeForm = (fields: Record<string, string>) => {
    const sets: string[] = [];
    const elements = Object.fromEntries(Object.entries(fields).map(([name, value]) => {
      const el = { _v: value, get value() { return this._v; }, set value(v: string) { sets.push(`${name}=${v}`); this._v = v; } };
      return [name, el];
    }));
    return { form: { elements: { namedItem: (n: string) => (Object.hasOwn(elements, n) ? elements[n] : null) } }, elements, sets };
  };
  const none = { status: "", category: "", priority: "", q: "" };

  it("resets the fields that still show an old choice (the case: 'Clear filters')", () => {
    const { form, elements } = fakeForm({ status: "RESOLVED", category: "vpn", priority: "HIGH", q: "wifi" });
    syncFormValues(form, none);
    expect(Object.values(elements).map((e) => e.value)).toEqual(["", "", "", ""]);
  });

  it("sets the fields to the filters of the address (the case: Back or a bookmark)", () => {
    const { form, elements } = fakeForm({ status: "", category: "", priority: "", q: "" });
    syncFormValues(form, { status: "DONE", category: "hardware", priority: "LOW", q: "keyboard" });
    expect(Object.values(elements).map((e) => e.value)).toEqual(["DONE", "hardware", "LOW", "keyboard"]);
  });

  it("does not touch a field that already shows the right value (it would move the cursor in the search box)", () => {
    const { form, sets } = fakeForm({ status: "DONE", category: "", priority: "", q: "wifi" });
    syncFormValues(form, { status: "DONE", category: "", priority: "", q: "wifi" });
    expect(sets).toEqual([]);
  });

  it("changes only the fields that differ", () => {
    const { form, sets } = fakeForm({ status: "DONE", category: "vpn", priority: "", q: "" });
    syncFormValues(form, { status: "DONE", category: "", priority: "", q: "" });
    expect(sets).toEqual(["category="]);
  });

  it("ignores a name that has no field", () => {
    const { form } = fakeForm({ status: "" });
    expect(() => syncFormValues(form, { status: "DONE", other: "x" } as never)).not.toThrow();
  });
});
