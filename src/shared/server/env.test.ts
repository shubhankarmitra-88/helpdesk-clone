import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvError, parseEnv } from "@/shared/server/env";

describe("parseEnv", () => {
  it("applies defaults when nothing is set", () => {
    expect(parseEnv({})).toEqual({ NODE_ENV: "development", LOG_LEVEL: "info", APP_URL: undefined, DATABASE_URL: undefined, AUTH_SECRET: undefined, AUTH_URL: undefined, AUTH_GOOGLE_ID: undefined, AUTH_GOOGLE_SECRET: undefined, ALLOWED_EMAIL_DOMAIN: "digit88.com", ENABLE_DEMO_LOGIN: undefined, STORAGE_DIR: undefined });
  });

  it("needs the mail key and the sender address together", () => {
    expect(() => parseEnv({ MAILEROO_API_KEY: "k" })).toThrow(/MAIL_FROM/);
    expect(() => parseEnv({ MAIL_FROM: "desk@example.com" })).toThrow(/MAILEROO_API_KEY/);
    expect(() => parseEnv({ MAILEROO_API_KEY: "k", MAIL_FROM: "not an address" })).toThrow(/MAIL_FROM/);
    expect(parseEnv({ MAILEROO_API_KEY: "k", MAIL_FROM: "desk@example.com" }).MAIL_FROM).toBe("desk@example.com");
  });

  it("needs a folder for files in production", () => {
    const ok = { NODE_ENV: "production", AUTH_SECRET: "s".repeat(32), AUTH_URL: "https://x.example.com" };
    expect(() => parseEnv(ok)).toThrow(/STORAGE_DIR/);
    expect(parseEnv({ ...ok, STORAGE_DIR: "/var/lib/helpdesk" }).STORAGE_DIR).toBe("/var/lib/helpdesk");
  });

  it("accepts valid values", () => {
    const env = parseEnv({ NODE_ENV: "production", LOG_LEVEL: "debug", APP_URL: "https://helpdesk.example.com", AUTH_SECRET: "s".repeat(32), AUTH_URL: "https://helpdesk.example.com", STORAGE_DIR: "/data" });
    expect(env).toEqual({ NODE_ENV: "production", LOG_LEVEL: "debug", APP_URL: "https://helpdesk.example.com", DATABASE_URL: undefined, AUTH_SECRET: "s".repeat(32), AUTH_URL: "https://helpdesk.example.com", AUTH_GOOGLE_ID: undefined, AUTH_GOOGLE_SECRET: undefined, ALLOWED_EMAIL_DOMAIN: "digit88.com", ENABLE_DEMO_LOGIN: undefined, STORAGE_DIR: "/data" });
  });

  it("treats empty strings as unset", () => {
    const env = parseEnv({ NODE_ENV: "", LOG_LEVEL: "", APP_URL: "" });
    expect(env).toEqual({ NODE_ENV: "development", LOG_LEVEL: "info", APP_URL: undefined, DATABASE_URL: undefined, AUTH_SECRET: undefined, AUTH_URL: undefined, AUTH_GOOGLE_ID: undefined, AUTH_GOOGLE_SECRET: undefined, ALLOWED_EMAIL_DOMAIN: "digit88.com", ENABLE_DEMO_LOGIN: undefined, STORAGE_DIR: undefined });
  });

  it("accepts a postgres URL and rejects other schemes", () => {
    expect(parseEnv({ DATABASE_URL: "postgresql://u:p@localhost:5432/db" }).DATABASE_URL).toBe("postgresql://u:p@localhost:5432/db");
    expect(parseEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/db" }).DATABASE_URL).toBe("postgres://u:p@localhost:5432/db");
    expect(() => parseEnv({ DATABASE_URL: "mysql://u:p@localhost/db" })).toThrow(/DATABASE_URL/);
  });

  it("ignores variables that are not in the schema", () => {
    expect(parseEnv({ PATH: "/usr/bin", SOMETHING_ELSE: "x" })).not.toHaveProperty("PATH");
  });

  it("rejects an invalid enum value and names the variable", () => {
    expect.assertions(3);
    try {
      parseEnv({ LOG_LEVEL: "loud" });
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      expect((error as EnvError).variables).toEqual(["LOG_LEVEL"]);
      expect((error as EnvError).message).toContain("LOG_LEVEL");
    }
  });

  it("reports every invalid variable once", () => {
    expect.assertions(1);
    try {
      parseEnv({ NODE_ENV: "staging", APP_URL: "not a url" });
    } catch (error) {
      expect((error as EnvError).variables.sort()).toEqual(["APP_URL", "NODE_ENV"]);
    }
  });

  it("never puts the offending value in the error message", () => {
    expect.assertions(1);
    try {
      parseEnv({ APP_URL: "super-secret-value-123" });
    } catch (error) {
      expect((error as EnvError).message).not.toContain("super-secret-value-123");
    }
  });
});

describe("auth settings", () => {
  const secret = "s".repeat(32);

  const prod = { NODE_ENV: "production", AUTH_SECRET: secret, AUTH_URL: "https://helpdesk.example.com", STORAGE_DIR: "/data" };

  it("requires AUTH_SECRET in production, and names it in the error", () => {
    expect(() => parseEnv({ ...prod, AUTH_SECRET: undefined })).toThrow(/AUTH_SECRET: is required when NODE_ENV=production/);
    expect(parseEnv(prod).AUTH_SECRET).toBe(secret);
  });

  it("requires AUTH_URL in production, and it must be a URL", () => {
    expect(() => parseEnv({ ...prod, AUTH_URL: undefined })).toThrow(/AUTH_URL: is required when NODE_ENV=production/);
    expect(() => parseEnv({ ...prod, AUTH_URL: "not a url" })).toThrow(/AUTH_URL/);
    expect(parseEnv(prod).AUTH_URL).toBe("https://helpdesk.example.com");
  });

  it("does not require AUTH_URL in development", () => {
    expect(parseEnv({ NODE_ENV: "development" }).AUTH_URL).toBeUndefined();
  });

  it("does not require AUTH_SECRET in development", () => {
    expect(() => parseEnv({ NODE_ENV: "development" })).not.toThrow();
  });

  it("rejects a short AUTH_SECRET without echoing it", () => {
    expect.assertions(2);
    try {
      parseEnv({ AUTH_SECRET: "short-secret-value" });
    } catch (error) {
      expect((error as EnvError).variables).toEqual(["AUTH_SECRET"]);
      expect((error as EnvError).message).not.toContain("short-secret-value");
    }
  });

  it("accepts ENABLE_DEMO_LOGIN=yes in development and rejects it in production", () => {
    expect(parseEnv({ ENABLE_DEMO_LOGIN: "yes" }).ENABLE_DEMO_LOGIN).toBe("yes");
    expect(() => parseEnv({ ...prod, ENABLE_DEMO_LOGIN: "yes" })).toThrow(/ENABLE_DEMO_LOGIN: must not be set when NODE_ENV=production/);
  });

  it.each([["true"], ["1"], ["YES"], ["on"]])("rejects ENABLE_DEMO_LOGIN=%s (only exactly 'yes')", (value) => {
    expect(() => parseEnv({ ENABLE_DEMO_LOGIN: value })).toThrow(/ENABLE_DEMO_LOGIN/);
  });

  it("treats an empty ENABLE_DEMO_LOGIN as off", () => {
    expect(parseEnv({ ENABLE_DEMO_LOGIN: "" }).ENABLE_DEMO_LOGIN).toBeUndefined();
  });

  it("defaults the allowed domain, trims and lowercases it", () => {
    expect(parseEnv({}).ALLOWED_EMAIL_DOMAIN).toBe("digit88.com");
    expect(parseEnv({ ALLOWED_EMAIL_DOMAIN: "  ACME.Org " }).ALLOWED_EMAIL_DOMAIN).toBe("acme.org");
    expect(parseEnv({ ALLOWED_EMAIL_DOMAIN: "" }).ALLOWED_EMAIL_DOMAIN).toBe("digit88.com");
  });

  it.each([["@digit88.com"], ["digit88"], ["a b.com"], ["digit88.com/evil"], ["-a.com"], ["a..com"], ["user@digit88.com"]])(
    "rejects the invalid domain %s",
    (value) => {
      expect(() => parseEnv({ ALLOWED_EMAIL_DOMAIN: value })).toThrow(/ALLOWED_EMAIL_DOMAIN/);
    },
  );
});

describe("getEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("reads process.env on first call and caches the result", async () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    const { getEnv } = await import("@/shared/server/env");
    expect(getEnv().LOG_LEVEL).toBe("warn");

    vi.stubEnv("LOG_LEVEL", "error");
    expect(getEnv().LOG_LEVEL).toBe("warn");
  });

  it("throws on invalid process.env and does not run at import time", async () => {
    vi.stubEnv("LOG_LEVEL", "loud");
    const mod = await import("@/shared/server/env");
    expect(() => mod.getEnv()).toThrow(mod.EnvError);
  });
});
