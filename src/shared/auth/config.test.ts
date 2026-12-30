import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@/generated/prisma/client";
import { createAuthConfig, isDemoLoginEnabled, SESSION_MAX_AGE_SECONDS } from "@/shared/auth/config";
import { parseEnv, type Env } from "@/shared/server/env";

const findFirst = vi.fn();
const create = vi.fn();
const db = { user: { findFirst, create } } as unknown as PrismaClient;
const log = { warn: vi.fn() };

const env = (extra: Record<string, string> = {}): Env => parseEnv({ AUTH_SECRET: "x".repeat(32), ...extra });
const build = (e: Env = env()) => createAuthConfig({ env: e, getDb: () => db, log });

const googleProfile = { email: "jane@digit88.com", email_verified: true, hd: "digit88.com", name: "Jane" };
const dbUser = { id: "u-1", email: "jane@digit88.com", name: "Jane", active: true, roles: ["REQUESTER"] };

type Callbacks = NonNullable<ReturnType<typeof build>["callbacks"]>;
const cb = (e?: Env) => build(e).callbacks as Required<Pick<Callbacks, "signIn" | "jwt" | "session">>;
const signIn = (callbacks: ReturnType<typeof cb>, args: object) => callbacks.signIn(args as never) as Promise<boolean>;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("isDemoLoginEnabled", () => {
  it("is on only with ENABLE_DEMO_LOGIN=yes outside production", () => {
    expect(isDemoLoginEnabled({ NODE_ENV: "development", ENABLE_DEMO_LOGIN: "yes" })).toBe(true);
    expect(isDemoLoginEnabled({ NODE_ENV: "test", ENABLE_DEMO_LOGIN: "yes" })).toBe(true);
    expect(isDemoLoginEnabled({ NODE_ENV: "development", ENABLE_DEMO_LOGIN: undefined })).toBe(false);
  });

  it("is always off in production, even if the switch is set", () => {
    expect(isDemoLoginEnabled({ NODE_ENV: "production", ENABLE_DEMO_LOGIN: "yes" })).toBe(false);
  });
});

describe("providers", () => {
  // Auth.js merges `options` over the top-level fields, so the final id is options.id when present.
  const ids = (e: Env) => (build(e).providers as { id: string; options?: { id?: string } }[]).map((p) => p.options?.id ?? p.id);

  it("has Google only when demo login is off", () => {
    expect(ids(env())).toEqual(["google"]);
  });

  it("adds the demo provider only when it is enabled", () => {
    expect(ids(env({ ENABLE_DEMO_LOGIN: "yes" }))).toEqual(["google", "demo"]);
  });

  it("uses JWT sessions of 12 hours and the login page for sign-in and errors", () => {
    const config = build();
    expect(config.session).toEqual({ strategy: "jwt", maxAge: SESSION_MAX_AGE_SECONDS });
    expect(SESSION_MAX_AGE_SECONDS).toBe(43200);
    expect(config.pages).toEqual({ signIn: "/login", error: "/login" });
    expect(config.secret).toBe("x".repeat(32));
  });
});

describe("demo authorize", () => {
  const authorize = (e: Env) => {
    const provider = (build(e).providers as { id: string; options?: { id?: string; authorize: (c: unknown) => Promise<unknown> } }[]).find((p) => p.options?.id === "demo")!;
    return provider.options!.authorize;
  };
  const enabled = () => env({ ENABLE_DEMO_LOGIN: "yes" });

  it("signs in a seeded, active demo user", async () => {
    findFirst.mockResolvedValue({ id: "u-9", email: "rita.requester@helpdesk.test", name: "Rita" });
    const result = await authorize(enabled())({ email: "Rita.Requester@helpdesk.test " });
    expect(result).toEqual({ id: "u-9", email: "rita.requester@helpdesk.test", name: "Rita" });
    expect(findFirst).toHaveBeenCalledWith({ where: { email: "rita.requester@helpdesk.test", active: true } });
  });

  it("refuses an email that is not one of the seeded demo users, without touching the database", async () => {
    expect(await authorize(enabled())({ email: "jane@digit88.com" })).toBeNull();
    expect(await authorize(enabled())({ email: "" })).toBeNull();
    expect(await authorize(enabled())({})).toBeNull();
    expect(await authorize(enabled())(undefined)).toBeNull();
    expect(findFirst).not.toHaveBeenCalled();
  });

  it("refuses a demo user who is missing or deactivated", async () => {
    findFirst.mockResolvedValue(null);
    expect(await authorize(enabled())({ email: "rita.requester@helpdesk.test" })).toBeNull();
  });
});

describe("signIn callback: demo", () => {
  it("allows the demo provider only while demo login is enabled", async () => {
    expect(await signIn(cb(env({ ENABLE_DEMO_LOGIN: "yes" })), { user: {}, account: { provider: "demo" } })).toBe(true);
    expect(await signIn(cb(env()), { user: {}, account: { provider: "demo" } })).toBe(false);
  });
});

describe("signIn callback: google", () => {
  it("lets in a company account and sets the session subject to our database id", async () => {
    findFirst.mockResolvedValue(dbUser);
    const user = { id: "google-sub-123" };
    expect(await signIn(cb(), { user, account: { provider: "google" }, profile: googleProfile })).toBe(true);
    expect(user.id).toBe("u-1");
  });

  it("creates a REQUESTER on first sign-in", async () => {
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ ...dbUser, id: "u-new" });
    const user = { id: "g" };
    await signIn(cb(), { user, account: { provider: "google" }, profile: googleProfile });
    expect(create).toHaveBeenCalledWith({ data: { email: "jane@digit88.com", name: "Jane", roles: ["REQUESTER"] } });
    expect(user.id).toBe("u-new");
  });

  it("rejects a foreign domain and logs the reason without the email", async () => {
    const result = await signIn(cb(), { user: { id: "g" }, account: { provider: "google" }, profile: { ...googleProfile, email: "jane@gmail.com", hd: undefined } });
    expect(result).toBe(false);
    expect(create).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalledWith({ provider: "google", reason: "wrong_domain" }, "sign-in rejected");
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain("gmail");
  });

  it("rejects an unverified email", async () => {
    expect(await signIn(cb(), { user: { id: "g" }, account: { provider: "google" }, profile: { ...googleProfile, email_verified: false } })).toBe(false);
  });

  it("rejects a deactivated user", async () => {
    findFirst.mockResolvedValue({ ...dbUser, active: false });
    expect(await signIn(cb(), { user: { id: "g" }, account: { provider: "google" }, profile: googleProfile })).toBe(false);
    expect(log.warn).toHaveBeenCalledWith({ provider: "google", reason: "inactive_user" }, "sign-in rejected");
  });

  it("uses the configured domain", async () => {
    findFirst.mockResolvedValue({ ...dbUser, email: "a@acme.org" });
    const profile = { email: "a@acme.org", email_verified: true, hd: "acme.org", name: "A" };
    expect(await signIn(cb(env({ ALLOWED_EMAIL_DOMAIN: "acme.org" })), { user: { id: "g" }, account: { provider: "google" }, profile })).toBe(true);
    expect(await signIn(cb(env({ ALLOWED_EMAIL_DOMAIN: "acme.org" })), { user: { id: "g" }, account: { provider: "google" }, profile: googleProfile })).toBe(false);
  });
});

describe("signIn callback: other providers", () => {
  it.each([["github"], [undefined]])("rejects provider %s", async (provider) => {
    expect(await signIn(cb(), { user: { id: "x" }, account: provider ? { provider } : null })).toBe(false);
    expect(log.warn).toHaveBeenCalledWith({ provider: provider ?? "unknown", reason: "unknown_provider" }, "sign-in rejected");
  });
});

describe("jwt and session callbacks", () => {
  it("puts our user id in the token at sign-in, and leaves the token alone later", async () => {
    const callbacks = cb();
    expect(await callbacks.jwt({ token: { sub: "google-sub" }, user: { id: "u-1" } } as never)).toMatchObject({ sub: "u-1" });
    expect(await callbacks.jwt({ token: { sub: "u-1" } } as never)).toMatchObject({ sub: "u-1" });
  });

  it("exposes the user id on the session and nothing about roles", async () => {
    const session = (await cb().session({ session: { user: { name: "J" }, expires: "x" }, token: { sub: "u-1" } } as never)) as unknown as { user: Record<string, unknown> };
    expect(session.user.id).toBe("u-1");
    expect(session.user).not.toHaveProperty("roles");
  });
});
