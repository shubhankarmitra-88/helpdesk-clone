import { describe, expect, it } from "vitest";
import { assertSafeToSeed } from "@/server/seed/seed";

describe("assertSafeToSeed", () => {
  it("allows development, test and unset NODE_ENV", () => {
    expect(() => assertSafeToSeed({ NODE_ENV: "development" })).not.toThrow();
    expect(() => assertSafeToSeed({ NODE_ENV: "test" })).not.toThrow();
    expect(() => assertSafeToSeed({})).not.toThrow();
  });

  it("refuses production", () => {
    expect(() => assertSafeToSeed({ NODE_ENV: "production" })).toThrow(/Refusing to seed/);
  });

  it("refuses production when the override is anything but exactly 'yes'", () => {
    for (const value of ["true", "1", "YES", "", undefined]) {
      expect(() => assertSafeToSeed({ NODE_ENV: "production", ALLOW_DEMO_SEED: value })).toThrow();
    }
  });

  it("allows production only with ALLOW_DEMO_SEED=yes", () => {
    expect(() => assertSafeToSeed({ NODE_ENV: "production", ALLOW_DEMO_SEED: "yes" })).not.toThrow();
  });
});
