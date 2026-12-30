import { describe, expect, it } from "vitest";
import config from "../../../next.config";

// The Next.js badge (only in `npm run dev`) sits bottom left by default, on top of the bell in the side bar.
// The end-to-end tests run the built app, which has no badge, so they cannot see this.
describe("next dev badge", () => {
  it("does not cover the side bar", () => {
    const badge = config.devIndicators;
    expect(badge === false || badge?.position?.endsWith("-right")).toBe(true);
  });
});
