import { expect, it } from "vitest";

// DEMO ONLY: this test fails on purpose, to show that CI catches a failing test. Do not merge this branch.
it("demo: CI must fail on this test", () => {
  expect(1 + 1).toBe(3);
});
