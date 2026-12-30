import { describe, expect, it } from "vitest";
import { PAGE_SIZE, formToHref, homeHref, nextPage, pageNumber, pageRange, parseHomeParams, previousPage, toListQuery } from "@/features/tickets/lib/home-params";

const C1 = "eyJ0IjoiMjAyNi0xMi0wMVQxMDowMDowMC4wMDBaIiwiaSI6ImExIn0";
const C2 = "eyJ0IjoiMjAyNi0xMi0wMVQwOTowMDowMC4wMDBaIiwiaSI6ImEyIn0";
const C3 = "eyJ0IjoiMjAyNi0xMi0wMVQwODowMDowMC4wMDBaIiwiaSI6ImEzIn0";

describe("parseHomeParams (the web address of the home page; it never throws)", () => {
  it("is page 1 with no filters when the address has nothing", () => {
    expect(parseHomeParams({})).toEqual({ filters: {}, trail: [] });
  });

  it("reads every filter and the paging", () => {
    expect(parseHomeParams({ status: "DONE", category: "hardware", priority: "HIGH", q: "laptop", cursor: C2, trail: C1 })).toEqual({
      filters: { status: "DONE", category: "hardware", priority: "HIGH", search: "laptop" }, cursor: C2, trail: [C1],
    });
  });

  it("treats empty values as 'not set' (a form sends every field, also the ones left empty)", () => {
    expect(parseHomeParams({ status: "", category: "", priority: "", q: "", cursor: "", trail: "" })).toEqual({ filters: {}, trail: [] });
    expect(parseHomeParams({ q: "   " })).toEqual({ filters: {}, trail: [] });
  });

  it("trims the search text", () => {
    expect(parseHomeParams({ q: "  wifi  " }).filters.search).toBe("wifi");
  });

  it("drops values that are not valid, instead of failing (someone edited the address by hand)", () => {
    expect(parseHomeParams({ status: "done", category: "Hardware!", priority: "urgent" })).toEqual({ filters: {}, trail: [] });
    expect(parseHomeParams({ status: "ARCHIVED" }).filters).toEqual({});
  });

  it("drops a search with control characters, a line break, or more than 100 characters", () => {
    expect(parseHomeParams({ q: "a\u0000b" }).filters.search).toBeUndefined();
    expect(parseHomeParams({ q: "a\nb" }).filters.search).toBeUndefined();
    expect(parseHomeParams({ q: "x".repeat(101) }).filters.search).toBeUndefined();
    expect(parseHomeParams({ q: "x".repeat(100) }).filters.search).toHaveLength(100);
  });

  it("accepts a request type key of 40 characters and drops one of 41", () => {
    expect(parseHomeParams({ category: `a${"b".repeat(39)}` }).filters.category).toHaveLength(40);
    expect(parseHomeParams({ category: `a${"b".repeat(40)}` }).filters).toEqual({});
  });

  it("does not read names that are only inherited from the prototype", () => {
    const inherited = Object.create({ status: "DONE", q: "secret", cursor: C1 });
    expect(parseHomeParams(inherited)).toEqual({ filters: {}, trail: [] });
  });

  it("uses the first value when a name is repeated", () => {
    expect(parseHomeParams({ status: ["DONE", "ASSIGNED"], q: ["a", "b"] }).filters).toEqual({ status: "DONE", search: "a" });
    expect(parseHomeParams({ status: [] }).filters).toEqual({});
  });

  it("ignores names it does not know", () => {
    expect(parseHomeParams({ foo: "bar", limit: "500", __proto__: "x" } as never)).toEqual({ filters: {}, trail: [] });
  });

  it("reads a trail of several cursors, and drops the whole trail when one part is bad", () => {
    expect(parseHomeParams({ cursor: C3, trail: `${C1}.${C2}` })).toEqual({ filters: {}, cursor: C3, trail: [C1, C2] });
    expect(parseHomeParams({ cursor: C3, trail: `${C1}.not valid!` })).toEqual({ filters: {}, cursor: C3, trail: [] });
    expect(parseHomeParams({ cursor: C3, trail: `${C1}..${C2}` }).trail).toEqual([]);
  });

  it("drops a cursor that is not made of cursor characters, and a trail that is too long", () => {
    expect(parseHomeParams({ cursor: "a b" }).cursor).toBeUndefined();
    expect(parseHomeParams({ cursor: "x".repeat(401) }).cursor).toBeUndefined();
    expect(parseHomeParams({ cursor: "x".repeat(400) }).cursor).toHaveLength(400);
    expect(parseHomeParams({ cursor: C1, trail: Array(51).fill("a").join(".") }).trail).toEqual([]);
    expect(parseHomeParams({ cursor: C1, trail: Array(50).fill("a").join(".") }).trail).toHaveLength(50);
  });

  it("a trail without a cursor means nothing: page 1", () => {
    expect(parseHomeParams({ trail: C1 })).toEqual({ filters: {}, trail: [] });
  });
});

describe("homeHref (a link back to the home page)", () => {
  it("is just / for page 1 with no filters", () => {
    expect(homeHref({ filters: {}, trail: [] })).toBe("/");
  });

  it("writes the filters in a fixed order, then the paging, and leaves out what is not set", () => {
    expect(homeHref({ filters: { search: "wifi", priority: "LOW", status: "DONE", category: "vpn" }, cursor: C2, trail: [C1] })).toBe(`/?status=DONE&category=vpn&priority=LOW&q=wifi&cursor=${C2}&trail=${C1}`);
    expect(homeHref({ filters: { category: "vpn" }, trail: [] })).toBe("/?category=vpn");
  });

  it("encodes the search text, so it cannot break the address", () => {
    const href = homeHref({ filters: { search: "a&b=c #1 100%" }, trail: [] });
    expect(href).toBe("/?q=a%26b%3Dc+%231+100%25");
    expect(parseHomeParams(Object.fromEntries(new URL(href, "http://x").searchParams))).toEqual({ filters: { search: "a&b=c #1 100%" }, trail: [] });
  });

  it("leaves the trail out when there is no cursor (a trail alone means nothing)", () => {
    expect(homeHref({ filters: { status: "DONE" }, trail: [C1, C2] })).toBe("/?status=DONE");
  });

  it("joins a trail with dots, and a round trip gives the same state", () => {
    const state = { filters: { status: "ASSIGNED" as const }, cursor: C3, trail: [C1, C2] };
    const href = homeHref(state);
    expect(href).toContain(`trail=${C1}.${C2}`);
    expect(parseHomeParams(Object.fromEntries(new URL(href, "http://x").searchParams))).toEqual(state);
  });
});

describe("paging: next, previous, page number", () => {
  const page1 = { filters: { category: "vpn" }, trail: [] as string[] };

  it("next from page 1 uses the cursor from the API and starts a trail", () => {
    expect(nextPage(page1, C1)).toEqual({ filters: { category: "vpn" }, cursor: C1, trail: [] });
  });

  it("next from page 2 remembers the cursor of page 2 in the trail", () => {
    expect(nextPage({ ...page1, cursor: C1 }, C2)).toEqual({ filters: { category: "vpn" }, cursor: C2, trail: [C1] });
    expect(nextPage({ ...page1, cursor: C2, trail: [C1] }, C3)).toEqual({ filters: { category: "vpn" }, cursor: C3, trail: [C1, C2] });
  });

  it("previous goes back one page, step by step, down to page 1", () => {
    const page4 = { ...page1, cursor: C3, trail: [C1, C2] };
    const page3 = previousPage(page4)!;
    expect(page3).toEqual({ filters: { category: "vpn" }, cursor: C2, trail: [C1] });
    const page2 = previousPage(page3)!;
    expect(page2).toEqual({ filters: { category: "vpn" }, cursor: C1, trail: [] });
    expect(previousPage(page2)).toEqual({ filters: { category: "vpn" }, trail: [] });
  });

  it("there is no previous page before page 1", () => {
    expect(previousPage(page1)).toBeNull();
  });

  it("numbers the pages from 1", () => {
    expect(pageNumber(page1)).toBe(1);
    expect(pageNumber({ ...page1, cursor: C1 })).toBe(2);
    expect(pageNumber({ ...page1, cursor: C2, trail: [C1] })).toBe(3);
    expect(pageNumber({ ...page1, cursor: C3, trail: [C1, C2] })).toBe(4);
  });

  it("next then previous gets back to the same page", () => {
    const start = { ...page1, cursor: C1, trail: [] as string[] };
    expect(previousPage(nextPage(start, C2))).toEqual(start);
  });
});

describe("pageRange ('Showing 21-40 of 57')", () => {
  it("counts from the page number and the size", () => {
    expect(PAGE_SIZE).toBe(20);
    expect(pageRange(1, 20, 57)).toEqual({ from: 1, to: 20, total: 57 });
    expect(pageRange(2, 20, 57)).toEqual({ from: 21, to: 40, total: 57 });
    expect(pageRange(3, 17, 57)).toEqual({ from: 41, to: 57, total: 57 });
  });

  it("is 1 of 1 for one ticket", () => {
    expect(pageRange(1, 1, 1)).toEqual({ from: 1, to: 1, total: 1 });
  });

  it("is empty when the page has no rows", () => {
    expect(pageRange(1, 0, 0)).toEqual({ from: 0, to: 0, total: 0 });
    expect(pageRange(5, 0, 12)).toEqual({ from: 0, to: 0, total: 12 }); // the address points past the end
  });
});

describe("toListQuery (the state as the list service wants it)", () => {
  it("turns the filters and the cursor into a list query with the page size", () => {
    const params = toListQuery({ filters: { status: "DONE", category: "vpn", priority: "LOW", search: "wifi" }, cursor: C1, trail: [] });
    expect(params.toString()).toBe(`status=DONE&category=vpn&priority=LOW&q=wifi&limit=20&cursor=${C1}`);
  });

  it("has only the limit for page 1 with no filters", () => {
    expect(toListQuery({ filters: {}, trail: [] }).toString()).toBe("limit=20");
  });
});

describe("formToHref (the filter form, as a clean address)", () => {
  it("keeps what is set, drops what is empty, in the fixed order", () => {
    expect(formToHref({ q: " wifi ", priority: "LOW", status: "", category: "vpn" })).toBe("/?category=vpn&priority=LOW&q=wifi");
  });

  it("is / when nothing is set", () => {
    expect(formToHref({ status: "", category: "", priority: "", q: "" })).toBe("/");
    expect(formToHref({})).toBe("/");
  });

  it("never carries the page (a new filter starts at page 1), even if the form had a cursor", () => {
    expect(formToHref({ status: "DONE", cursor: C1, trail: C2 })).toBe("/?status=DONE");
  });

  it("drops values that are not valid, as the address parser does", () => {
    expect(formToHref({ status: "nope", priority: "urgent", q: "a\nb" })).toBe("/");
  });

  it("ignores File values (a form can hold them)", () => {
    expect(formToHref({ status: new Blob(["x"]) as never, q: "ok" })).toBe("/?q=ok");
  });
});
