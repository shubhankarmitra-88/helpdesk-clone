import { describe, expect, it } from "vitest";
import { safeRedirectPath } from "@/shared/auth/redirect";

describe("safeRedirectPath", () => {
  it.each([["/"], ["/tickets/TN-000028"], ["/tickets?status=open&q=a%20b"], ["/design#colors"]])("keeps the same-site path %s", (path) => {
    expect(safeRedirectPath(path)).toBe(path);
  });

  it.each([
    ["absolute URL", "https://evil.com"],
    ["protocol-relative", "//evil.com"],
    ["backslash trick", "/\\evil.com"],
    ["no leading slash", "evil.com"],
    ["javascript scheme", "javascript:alert(1)"],
    ["data scheme", "data:text/html,x"],
    ["newline (header injection)", "/ok\r\nSet-Cookie: a=b"],
    ["tab", "/ok\tx"],
    ["dot segment hides // (/.//evil.com)", "/.//evil.com"],
    ["double dot segment hides //", "/..//evil.com"],
    ["nested dot segment hides //", "/a/..//evil.com"],
    ["dot segment before a backslash", "/./\\evil.com"],
    ["empty", ""],
    ["not a string", 42],
    ["null", null],
    ["undefined", undefined],
    ["too long", "/" + "a".repeat(3000)],
  ])("falls back for %s", (_name, value) => {
    expect(safeRedirectPath(value)).toBe("/");
  });

  it("normalizes harmless dot segments but never returns a path that starts with //", () => {
    expect(safeRedirectPath("/ok/../x")).toBe("/x");
    expect(safeRedirectPath("/./tickets")).toBe("/tickets");
    for (const input of ["/.//a", "/..//a", "/a/..//a", "/./\\a", "/.///a"]) {
      expect(safeRedirectPath(input).startsWith("//")).toBe(false);
    }
  });

  it("keeps a percent-encoded slash as text (it is not a path separator)", () => {
    expect(safeRedirectPath("/%2F/evil.com")).toBe("/%2F/evil.com");
  });

  it("uses the given fallback", () => {
    expect(safeRedirectPath("//evil.com", "/home")).toBe("/home");
  });
});
