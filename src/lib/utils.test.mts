import { test } from "node:test";
import assert from "node:assert/strict";
import { cn } from "./utils.ts";

test("cn joins class names and skips falsy values", () => {
  assert.equal(cn("a", false, undefined, null, "b"), "a b");
});

test("cn supports conditional objects and arrays", () => {
  assert.equal(cn(["a", { b: true, c: false }]), "a b");
});

test("cn lets the later Tailwind class win a conflict", () => {
  assert.equal(cn("px-2 py-1", "px-4"), "py-1 px-4");
  assert.equal(cn("bg-primary", "bg-secondary"), "bg-secondary");
});

test("cn keeps non-conflicting Tailwind classes", () => {
  assert.equal(cn("text-sm", "font-bold"), "text-sm font-bold");
});
