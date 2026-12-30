import { describe, expect, it } from "vitest";
import { decideAccess, isPublicPath } from "@/shared/auth/access";

describe("isPublicPath", () => {
  it.each(["/login", "/api/health", "/api/auth/session", "/api/auth/callback/google", "/_next/static/x.js", "/favicon.ico", "/a/abc", "/api/email-approval"])("%s is public", (p) => {
    expect(isPublicPath(p)).toBe(true);
  });

  it.each(["/", "/design", "/tickets/new", "/api/tickets", "/api/authx", "/api/auth", "/login/extra", "/api/health/deep", "/_nextish", "/a", "/approvals", "/api/email-approval/x", "/api/approvals"])(
    "%s is protected",
    (p) => {
      expect(isPublicPath(p)).toBe(false);
    },
  );
});

describe("decideAccess", () => {
  it("lets anyone open public paths", () => {
    expect(decideAccess({ pathname: "/login", signedIn: false })).toEqual({ action: "allow" });
    expect(decideAccess({ pathname: "/api/health", signedIn: false })).toEqual({ action: "allow" });
  });

  it("lets a signed-in user open protected paths", () => {
    expect(decideAccess({ pathname: "/tickets/new", signedIn: true })).toEqual({ action: "allow" });
    expect(decideAccess({ pathname: "/api/tickets", signedIn: true })).toEqual({ action: "allow" });
  });

  it("sends signed-out page visits to the login page", () => {
    expect(decideAccess({ pathname: "/", signedIn: false })).toEqual({ action: "login" });
    expect(decideAccess({ pathname: "/design", signedIn: false })).toEqual({ action: "login" });
  });

  it("answers signed-out API calls with 401, not a redirect", () => {
    expect(decideAccess({ pathname: "/api/tickets", signedIn: false })).toEqual({ action: "unauthorized" });
    expect(decideAccess({ pathname: "/api/admin/users", signedIn: false })).toEqual({ action: "unauthorized" });
  });
});
