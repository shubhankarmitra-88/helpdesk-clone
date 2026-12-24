import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvError, parseEnv } from "@/server/env";

describe("parseEnv", () => {
  it("applies defaults when nothing is set", () => {
    expect(parseEnv({})).toEqual({ NODE_ENV: "development", LOG_LEVEL: "info", APP_URL: undefined, DATABASE_URL: undefined });
  });

  it("accepts valid values", () => {
    const env = parseEnv({ NODE_ENV: "production", LOG_LEVEL: "debug", APP_URL: "https://helpdesk.example.com" });
    expect(env).toEqual({ NODE_ENV: "production", LOG_LEVEL: "debug", APP_URL: "https://helpdesk.example.com", DATABASE_URL: undefined });
  });

  it("treats empty strings as unset", () => {
    const env = parseEnv({ NODE_ENV: "", LOG_LEVEL: "", APP_URL: "" });
    expect(env).toEqual({ NODE_ENV: "development", LOG_LEVEL: "info", APP_URL: undefined, DATABASE_URL: undefined });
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

describe("getEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("reads process.env on first call and caches the result", async () => {
    vi.stubEnv("LOG_LEVEL", "warn");
    const { getEnv } = await import("@/server/env");
    expect(getEnv().LOG_LEVEL).toBe("warn");

    vi.stubEnv("LOG_LEVEL", "error");
    expect(getEnv().LOG_LEVEL).toBe("warn");
  });

  it("throws on invalid process.env and does not run at import time", async () => {
    vi.stubEnv("LOG_LEVEL", "loud");
    const mod = await import("@/server/env");
    expect(() => mod.getEnv()).toThrow(mod.EnvError);
  });
});
