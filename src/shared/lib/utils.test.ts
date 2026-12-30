import { describe, expect, it } from "vitest";
import { cn } from "@/shared/lib/utils";

const classes = (s: string) => s.split(" ").sort();

describe("cn", () => {
  it("joins class names and skips falsy values", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
  });

  it("supports conditional objects and arrays", () => {
    expect(cn(["a", { b: true, c: false }])).toBe("a b");
  });

  it("lets the later Tailwind class win a conflict", () => {
    expect(classes(cn("px-2 py-1", "px-4"))).toEqual(["px-4", "py-1"]);
    expect(cn("bg-primary", "bg-secondary")).toBe("bg-secondary");
  });

  it("keeps different project color tokens that do not conflict", () => {
    expect(classes(cn("text-xs", "text-orange-deep"))).toEqual(["text-orange-deep", "text-xs"]);
  });

  it("resolves conflicts between project pill colors", () => {
    expect(cn("bg-pill-red/15", "bg-pill-green/15")).toBe("bg-pill-green/15");
  });

  it("keeps the custom label-mono utility next to a font size", () => {
    expect(classes(cn("label-mono", "text-sm"))).toEqual(["label-mono", "text-sm"]);
  });
});
