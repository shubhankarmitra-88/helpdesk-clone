import { describe, expect, it } from "vitest";
import { CATALOG } from "@/features/catalog/server/catalog-data";
import { validateCreateInput, type CategoryChoice } from "@/features/tickets/server/input";
import { AppError, type FieldErrors } from "@/shared/server/errors";

const choice = (key: string): CategoryChoice => {
  const c = CATALOG.find((x) => x.key === key)!;
  return { id: `id-${key}`, key, needsApproval: c.needsApproval, groupId: "g-it", fields: c.fields, subCategories: c.subCategories.map((s) => ({ id: `sub-${s.key}`, key: s.key })) };
};
const categories = CATALOG.map((c) => choice(c.key));

const valid = { categoryKey: "hardware", subCategoryKey: "laptop", title: "Laptop keeps freezing", description: "It freezes with AI tools.", extra: { justification: "Needs more RAM" } };
const problems = (body: Record<string, unknown>, list = categories): FieldErrors => {
  try {
    validateCreateInput(body, list);
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe("VALIDATION");
    return (e as AppError).fields!;
  }
  throw new Error("expected validation to fail");
};

describe("a valid request", () => {
  it("returns the category, the sub-category id, trimmed text, the default priority and the checked extra fields", () => {
    const out = validateCreateInput({ ...valid, title: "  Laptop keeps freezing ", extra: { justification: " Needs more RAM ", itemName: "MacBook" } }, categories);
    expect(out).toMatchObject({
      category: { key: "hardware", needsApproval: true, groupId: "g-it" },
      subCategoryId: "sub-laptop",
      title: "Laptop keeps freezing",
      description: "It freezes with AI tools.",
      priority: "MEDIUM",
      extra: { itemName: "MacBook", justification: "Needs more RAM", urgency: "standard" }, // the select default is applied
    });
  });

  it("accepts every priority", () => {
    for (const priority of ["LOW", "MEDIUM", "HIGH", "CRITICAL"]) expect(validateCreateInput({ ...valid, priority }, categories).priority).toBe(priority);
  });

  it("treats a missing or null priority as MEDIUM", () => {
    expect(validateCreateInput({ ...valid, priority: null }, categories).priority).toBe("MEDIUM");
  });

  it("accepts a category with no sub-categories and no extra fields (Other)", () => {
    const out = validateCreateInput({ categoryKey: "other", title: "Something else", description: "Details" }, categories);
    expect(out).toMatchObject({ category: { key: "other" }, subCategoryId: null, extra: {} });
    expect(validateCreateInput({ categoryKey: "other", subCategoryKey: null, title: "t", description: "d", extra: null }, categories).extra).toEqual({});
  });

  it("accepts every category with a sample built from the catalog", () => {
    for (const c of CATALOG) {
      const extra: Record<string, string> = {};
      for (const f of c.fields) extra[f.key] = f.type === "select" ? f.options[0].value : "ok";
      const body = { categoryKey: c.key, subCategoryKey: c.subCategories[0]?.key, title: "t", description: "d", extra };
      expect(() => validateCreateInput(body, categories), c.key).not.toThrow();
    }
  });

  it("allows new lines in the description and counts characters, not bytes", () => {
    expect(validateCreateInput({ ...valid, description: "line 1\nline 2\ttab" }, categories).description).toBe("line 1\nline 2\ttab");
    expect(() => validateCreateInput({ ...valid, title: "😀".repeat(200), description: "😀".repeat(9900) }, categories)).not.toThrow();
  });

  it("does not change the body it is given", () => {
    const body = structuredClone(valid);
    validateCreateInput(body, categories);
    expect(body).toEqual(valid);
  });
});

describe("the category", () => {
  it.each([[undefined], [null], [""], ["  "]])("is required: %j", (categoryKey) => {
    expect(problems({ ...valid, categoryKey }).categoryKey).toEqual(["is required"]);
  });

  it.each([[5], [true], [["hardware"]], [{}]])("must be text: %j", (categoryKey) => {
    expect(problems({ ...valid, categoryKey }).categoryKey).toEqual(["must be text"]);
  });

  it("must be a request type that exists (and is active: the caller gives only active ones)", () => {
    expect(problems({ ...valid, categoryKey: "nope" }).categoryKey).toEqual(["is not a request type"]);
    expect(problems({ ...valid, categoryKey: "Hardware" }).categoryKey).toEqual(["is not a request type"]); // exact match
    expect(problems({ ...valid, categoryKey: "hardware" }, categories.filter((c) => c.key !== "hardware")).categoryKey).toEqual(["is not a request type"]);
  });

  it("does not look the category up by an inherited name", () => {
    for (const categoryKey of ["constructor", "__proto__", "toString"]) expect(problems({ ...valid, categoryKey }).categoryKey).toEqual(["is not a request type"]);
  });
});

describe("the sub-category", () => {
  it("is required when the category has sub-categories", () => {
    expect(problems({ ...valid, subCategoryKey: undefined }).subCategoryKey).toEqual(["is required"]);
    expect(problems({ ...valid, subCategoryKey: "" }).subCategoryKey).toEqual(["is required"]);
  });

  it("must belong to the category", () => {
    expect(problems({ ...valid, subCategoryKey: "wifi" }).subCategoryKey).toEqual(["is not a sub-category of this request type"]); // wifi belongs to VPN
    expect(problems({ ...valid, subCategoryKey: "nope" }).subCategoryKey).toEqual(["is not a sub-category of this request type"]);
  });

  it("must be text", () => {
    expect(problems({ ...valid, subCategoryKey: 5 }).subCategoryKey).toEqual(["must be text"]);
  });

  it("must not be given when the category has none", () => {
    expect(problems({ categoryKey: "other", subCategoryKey: "x", title: "t", description: "d" }).subCategoryKey).toEqual(["this request type has no sub-categories"]);
  });

  it("is not checked when the category itself is wrong (one problem at a time, not a confusing second one)", () => {
    const fields = problems({ ...valid, categoryKey: "nope", subCategoryKey: "laptop" });
    expect(Object.keys(fields)).toEqual(["categoryKey"]);
  });
});

describe("the title", () => {
  it.each([[undefined], [null], [""], ["   "]])("is required: %j", (title) => {
    expect(problems({ ...valid, title }).title).toEqual(["is required"]);
  });

  it("must be text", () => {
    expect(problems({ ...valid, title: 5 }).title).toEqual(["must be text"]);
  });

  it("is at most 200 characters after trimming", () => {
    expect(() => validateCreateInput({ ...valid, title: "a".repeat(200) }, categories)).not.toThrow();
    expect(() => validateCreateInput({ ...valid, title: `  ${"a".repeat(200)}  ` }, categories)).not.toThrow();
    expect(problems({ ...valid, title: "a".repeat(201) }).title).toEqual(["must be at most 200 characters"]);
  });

  it("must be one line, without control characters", () => {
    expect(problems({ ...valid, title: "a\nb" }).title).toEqual(["must be a single line"]);
    expect(problems({ ...valid, title: "a\tb" }).title).toEqual(["must be a single line"]);
    expect(problems({ ...valid, title: "a\u0000b" }).title).toEqual(["contains characters that are not allowed"]);
  });
});

describe("the description", () => {
  it.each([[undefined], [null], [""], ["\n  \t"]])("is required: %j", (description) => {
    expect(problems({ ...valid, description }).description).toEqual(["is required"]);
  });

  it("is at most 9900 characters, and has no control characters", () => {
    expect(() => validateCreateInput({ ...valid, description: "d".repeat(9900) }, categories)).not.toThrow();
    expect(problems({ ...valid, description: "d".repeat(9901) }).description).toEqual(["must be at most 9900 characters"]);
    expect(problems({ ...valid, description: "a\u0000b" }).description).toEqual(["contains characters that are not allowed"]);
    expect(problems({ ...valid, description: ["x"] }).description).toEqual(["must be text"]);
  });
});

describe("the priority", () => {
  it.each([["low"], ["Medium"], ["URGENT"], [""], [5], [true]])("refuses %j", (priority) => {
    expect(problems({ ...valid, priority }).priority).toEqual(["must be one of: LOW, MEDIUM, HIGH, CRITICAL"]);
  });
});

describe("the extra fields", () => {
  it("are checked against the category, and reported as extra.<key>", () => {
    expect(problems({ ...valid, extra: {} })).toEqual({ "extra.justification": ["is required"] });
    expect(problems({ ...valid, extra: { justification: "x", urgency: "asap", hack: 1 } })).toEqual({
      "extra.urgency": ["must be one of: standard, expedited"],
      "extra.hack": ["is not a field of this request type"],
    });
  });

  it("must be an object", () => {
    expect(problems({ ...valid, extra: "text" }).extra).toEqual(["must be an object"]);
    expect(problems({ ...valid, extra: [1] }).extra).toEqual(["must be an object"]);
  });

  it("use the field list of the chosen category, not another one", () => {
    expect(problems({ categoryKey: "software", subCategoryKey: "new-license", title: "t", description: "d", extra: { justification: "x" } })).toEqual({
      "extra.why": ["is required"],
      "extra.justification": ["is not a field of this request type"],
    });
  });

  it("are skipped when the category is unknown (their rules cannot be known)", () => {
    expect(Object.keys(problems({ ...valid, categoryKey: "nope", extra: { anything: 1 } }))).toEqual(["categoryKey"]);
  });
});

describe("the body as a whole", () => {
  it("reports problems in every part at once", () => {
    const fields = problems({ categoryKey: "hardware", subCategoryKey: "wifi", title: "", description: 5, priority: "x", extra: {} });
    expect(Object.keys(fields).sort()).toEqual(["description", "extra.justification", "priority", "subCategoryKey", "title"]);
  });

  it("refuses fields it does not know, and names them", () => {
    expect(problems({ ...valid, status: "DONE", requesterId: "x" })).toEqual({
      status: ["is not a field of this request"],
      requesterId: ["is not a field of this request"],
    });
  });

  it("cannot be used to set what only the server decides (status, approver, group, code, version, assignee)", () => {
    for (const key of ["status", "approverId", "groupId", "code", "version", "assigneeId", "routedAt", "requesterId", "idempotencyKey"]) {
      expect(problems({ ...valid, [key]: "x" }), key).toHaveProperty(key);
    }
  });

  it("caps the number of unknown fields it names", () => {
    const many = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, 1]));
    const fields = problems({ ...valid, ...many });
    expect(Object.keys(fields).length).toBeLessThanOrEqual(21);
    expect(JSON.stringify(fields)).toContain("480 more unknown fields");
  });

  it("does not trust inherited names or __proto__", () => {
    const body = JSON.parse('{"__proto__": {"polluted": 1}, "constructor": "x"}');
    expect(Object.keys(problems({ ...valid, ...body })).sort()).toEqual(["__proto__", "constructor"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("never repeats what was sent", () => {
    const fields = problems({ ...valid, title: ["SECRET-VALUE-123"], priority: "SECRET-VALUE-123", categoryKey: "SECRET-VALUE-123" });
    expect(JSON.stringify(fields)).not.toContain("SECRET-VALUE-123");
  });
});
