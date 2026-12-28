import { describe, expect, it } from "vitest";
import { decideGoogleProfile } from "@/server/auth/google";

const ok = { email: "Jane.Doe@Digit88.com", email_verified: true, hd: "digit88.com", name: "Jane Doe" };

describe("decideGoogleProfile", () => {
  it("accepts a verified company account and lowercases the email", () => {
    expect(decideGoogleProfile(ok, "digit88.com")).toEqual({ ok: true, email: "jane.doe@digit88.com", name: "Jane Doe" });
  });

  it("falls back to the part before @ when Google sends no name", () => {
    expect(decideGoogleProfile({ ...ok, name: "  " }, "digit88.com")).toMatchObject({ ok: true, name: "jane.doe" });
    expect(decideGoogleProfile({ ...ok, name: undefined }, "digit88.com")).toMatchObject({ name: "jane.doe" });
  });

  it("rejects a missing profile or email", () => {
    expect(decideGoogleProfile(undefined, "digit88.com")).toEqual({ ok: false, reason: "no_email" });
    expect(decideGoogleProfile({ ...ok, email: undefined }, "digit88.com")).toEqual({ ok: false, reason: "no_email" });
    expect(decideGoogleProfile({ ...ok, email: "" }, "digit88.com")).toEqual({ ok: false, reason: "no_email" });
    expect(decideGoogleProfile({ ...ok, email: "@digit88.com" }, "digit88.com")).toEqual({ ok: false, reason: "no_email" });
    expect(decideGoogleProfile({ ...ok, email: 42 }, "digit88.com")).toEqual({ ok: false, reason: "no_email" });
  });

  it.each([[false], [undefined], ["true"], [1], [null]])("rejects email_verified = %s", (value) => {
    expect(decideGoogleProfile({ ...ok, email_verified: value }, "digit88.com")).toEqual({ ok: false, reason: "email_not_verified" });
  });

  it.each([
    ["other company", "jane@other.com"],
    ["gmail", "jane@gmail.com"],
    ["domain as a prefix of another", "jane@digit88.com.attacker.io"],
    ["subdomain", "jane@sub.digit88.com"],
    ["lookalike", "jane@digit88.co"],
    ["domain inside local part", "digit88.com@evil.com"],
    ["two @ signs", "a@digit88.com@evil.com"],
  ])("rejects the wrong domain: %s", (_name, email) => {
    expect(decideGoogleProfile({ ...ok, email }, "digit88.com")).toEqual({ ok: false, reason: "wrong_domain" });
  });

  it("rejects a matching email without the Workspace hosted-domain claim", () => {
    expect(decideGoogleProfile({ ...ok, hd: undefined }, "digit88.com")).toEqual({ ok: false, reason: "wrong_hosted_domain" });
    expect(decideGoogleProfile({ ...ok, hd: "other.com" }, "digit88.com")).toEqual({ ok: false, reason: "wrong_hosted_domain" });
    expect(decideGoogleProfile({ ...ok, hd: 5 }, "digit88.com")).toEqual({ ok: false, reason: "wrong_hosted_domain" });
  });

  it("compares the hosted domain case-insensitively", () => {
    expect(decideGoogleProfile({ ...ok, hd: "DIGIT88.COM" }, "digit88.com").ok).toBe(true);
  });

  it("uses the configured domain, not a fixed one", () => {
    expect(decideGoogleProfile({ email: "a@acme.org", email_verified: true, hd: "acme.org" }, "acme.org").ok).toBe(true);
    expect(decideGoogleProfile(ok, "acme.org")).toEqual({ ok: false, reason: "wrong_domain" });
  });
});
