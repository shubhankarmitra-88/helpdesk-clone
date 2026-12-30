import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// In development, hot reload re-runs modules but keeps globalThis. After `prisma generate` the generated
// client is a NEW class. A client kept from before would not know the new tables ("Cannot read properties of
// undefined (reading 'findMany')"). getDb() must notice and build a fresh client.

const makeClientClass = (name: string) => {
  const disconnect = vi.fn(async () => {});
  class Client {
    static label = name;
    $disconnect = disconnect;
    label = name;
  }
  return { Client, disconnect };
};

async function loadDbWith(client: ReturnType<typeof makeClientClass>) {
  vi.resetModules();
  vi.doMock("@/generated/prisma/client", () => ({ PrismaClient: client.Client }));
  vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
  vi.doMock("@/shared/server/env", () => ({ getEnv: () => ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" }) }));
  return import("@/shared/server/db");
}

const globals = globalThis as unknown as Record<string, unknown>;
const clearCaches = () => {
  for (const key of Object.keys(globals)) if (key.startsWith("__")) delete globals[key];
};

beforeEach(clearCaches);
afterEach(() => {
  clearCaches();
  vi.doUnmock("@/generated/prisma/client");
  vi.doUnmock("@prisma/adapter-pg");
  vi.doUnmock("@/shared/server/env");
});

describe("getDb", () => {
  it("returns the same client on every call (one per process)", async () => {
    const a = makeClientClass("A");
    const { getDb } = await loadDbWith(a);
    expect(getDb()).toBe(getDb());
    expect((getDb() as unknown as { label: string }).label).toBe("A");
  });

  it("keeps the client when the module is reloaded but the generated client class is the same", async () => {
    const a = makeClientClass("A");
    const first = (await loadDbWith(a)).getDb();
    vi.resetModules();
    vi.doMock("@/generated/prisma/client", () => ({ PrismaClient: a.Client })); // same class
    vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
    vi.doMock("@/shared/server/env", () => ({ getEnv: () => ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" }) }));
    const second = (await import("@/shared/server/db")).getDb();
    expect(second).toBe(first);
    expect(a.disconnect).not.toHaveBeenCalled();
  });

  it("builds a fresh client for a new generated client class, and leaves the old one open for its users", async () => {
    const a = makeClientClass("A");
    const b = makeClientClass("B");
    const old = (await loadDbWith(a)).getDb();
    expect((old as unknown as { label: string }).label).toBe("A");

    const renewed = (await loadDbWith(b)).getDb(); // globalThis survived, the class changed
    expect((renewed as unknown as { label: string }).label).toBe("B");
    expect(renewed).not.toBe(old);
    expect((await loadDbWith(a)).getDb()).toBe(old);
    expect(a.disconnect).not.toHaveBeenCalled();
    expect(b.disconnect).not.toHaveBeenCalled();
  });
});
