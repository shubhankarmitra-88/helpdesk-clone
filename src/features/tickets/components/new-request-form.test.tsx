import { describe, expect, it, vi } from "vitest";
import { changeDraft, submitDraft, unshownErrors, warnBeforeLeaving } from "@/features/tickets/components/new-request-form";
import { emptyDraft } from "@/features/tickets/lib/new-request";

const change = (name: string, value: string, draft = emptyDraft()) => changeDraft(draft, { name, value });

describe("changeDraft", () => {
  it("sets the plain fields", () => {
    expect(change("title", "a").title).toBe("a");
    expect(change("description", "b").description).toBe("b");
    expect(change("priority", "HIGH").priority).toBe("HIGH");
    expect(change("subCategoryKey", "laptop").subCategoryKey).toBe("laptop");
  });
  it("sets an extra field without losing the others", () => {
    expect(change("extra.why", "x", { ...emptyDraft(), extra: { software: "y" } }).extra).toEqual({ software: "y", why: "x" });
  });
  it("clears the fields of the old type when the type changes", () => {
    expect(change("categoryKey", "vpn", { ...emptyDraft(), categoryKey: "hardware", subCategoryKey: "laptop" }).subCategoryKey).toBe("");
  });
  it("ignores a priority that does not exist", () => {
    expect(change("priority", "URGENT").priority).toBe("MEDIUM");
  });
  it("ignores a name it does not know", () => {
    const draft = emptyDraft();
    expect(change("status", "DONE", draft)).toBe(draft);
  });
});

describe("submitDraft", () => {
  const run = async (result: Awaited<ReturnType<Parameters<typeof submitDraft>[0]>>) => {
    const ui = { created: vi.fn(), failed: vi.fn() };
    const send = vi.fn(async () => result);
    await submitDraft(send, { ...emptyDraft(), title: "t" }, undefined, ui);
    return { send, ui };
  };
  it("sends the request once and reports the new ticket", async () => {
    const { send, ui } = await run({ kind: "created", code: "TN-000001" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ title: "t", description: "", priority: "MEDIUM" });
    expect(ui.created).toHaveBeenCalledWith("TN-000001");
    expect(ui.failed).not.toHaveBeenCalled();
  });
  it("reports field errors, without a second message when each error has a field on screen", async () => {
    const { ui } = await run({ kind: "invalid", fields: { title: ["is required"] }, message: "Some fields are not valid." });
    expect(ui.failed).toHaveBeenCalledWith({ title: ["is required"] }, "Some fields are not valid.");
    expect(ui.created).not.toHaveBeenCalled();
  });
  it("reports another error", async () => {
    const { ui } = await run({ kind: "error", message: "Nobody can approve." });
    expect(ui.failed).toHaveBeenCalledWith({}, "Nobody can approve.");
  });
  it("does nothing while a request is on its way", async () => {
    const { ui } = await run({ kind: "busy" });
    expect(ui.created).not.toHaveBeenCalled();
    expect(ui.failed).not.toHaveBeenCalled();
  });
});

describe("warnBeforeLeaving", () => {
  const target = () => ({ addEventListener: vi.fn(), removeEventListener: vi.fn() });
  it("adds nothing before the person types", () => {
    const window = target();
    expect(warnBeforeLeaving(window, false)).toBeUndefined();
    expect(window.addEventListener).not.toHaveBeenCalled();
  });
  it("asks the browser to warn after the person types, and stops on cleanup", () => {
    const window = target();
    const stop = warnBeforeLeaving(window, true);
    const [type, listener] = window.addEventListener.mock.calls[0]!;
    expect(type).toBe("beforeunload");
    const event = { preventDefault: vi.fn() };
    listener(event);
    expect(event.preventDefault).toHaveBeenCalled();
    stop!();
    expect(window.removeEventListener).toHaveBeenCalledWith("beforeunload", listener);
  });
});

describe("unshownErrors", () => {
  const category = { key: "hardware", name: "H", icon: "x", needsApproval: true, subCategories: [{ key: "a", name: "A" }], fields: [{ key: "why", label: "Why", type: "textarea" as const, required: true, maxLength: 9 }] };
  const fields = { categoryKey: ["1"], subCategoryKey: ["2"], title: ["3"], description: ["4"], priority: ["5"], "extra.why": ["6"], "extra.old": ["7"], "Idempotency-Key": ["8"] };
  it("keeps only the errors that have no field on screen", () => {
    expect(unshownErrors(fields, category).map(([name]) => name)).toEqual(["extra.old", "Idempotency-Key"]);
  });
  it("lists the sub-category and extra errors when no type is chosen", () => {
    expect(unshownErrors(fields, undefined).map(([name]) => name)).toEqual(["subCategoryKey", "extra.why", "extra.old", "Idempotency-Key"]);
  });
});
