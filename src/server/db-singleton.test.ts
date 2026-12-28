import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// In development, hot reload re-runs modules but keeps globalThis. After `prisma generate` the generated
// client is a NEW class. A client kept from before would not know the new tables ("Cannot read properties of
// undefined (reading 'findMany')"). getDb() must notice and build a fresh client.

// `failDisconnect` uses a plain function, not vi.fn(): a vi.fn() attaches its own handler to the promise it returns,
// which would hide an unhandled rejection from the test.
const makeClientClass = (name: string, options: { failDisconnect?: boolean } = {}) => {
  const disconnect = vi.fn(async () => {});
  let plainCalls = 0;
  class Client {
    static label = name;
    $disconnect = options.failDisconnect
      ? () => {
          plainCalls++;
          return Promise.reject(new Error("already closed"));
        }
      : disconnect;
    label = name;
  }
  return { Client, disconnect, plainCalls: () => plainCalls };
};

async function loadDbWith(client: ReturnType<typeof makeClientClass>) {
  vi.resetModules();
  vi.doMock("@/generated/prisma/client", () => ({ PrismaClient: client.Client }));
  vi.doMock("@prisma/adapter-pg", () => ({ PrismaPg: class {} }));
  vi.doMock("@/server/env", () => ({ getEnv: () => ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" }) }));
  return import("@/server/db");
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
  vi.doUnmock("@/server/env");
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
    vi.doMock("@/server/env", () => ({ getEnv: () => ({ DATABASE_URL: "postgresql://u:p@localhost:5432/x" }) }));
    const second = (await import("@/server/db")).getDb();
    expect(second).toBe(first);
    expect(a.disconnect).not.toHaveBeenCalled();
  });

  it("builds a fresh client after the generated client was regenerated, and disconnects the old one", async () => {
    const a = makeClientClass("A");
    const b = makeClientClass("B");
    const old = (await loadDbWith(a)).getDb();
    expect((old as unknown as { label: string }).label).toBe("A");

    const renewed = (await loadDbWith(b)).getDb(); // globalThis survived, the class changed
    expect((renewed as unknown as { label: string }).label).toBe("B");
    expect(renewed).not.toBe(old);
    expect(a.disconnect).toHaveBeenCalledTimes(1);
    expect(b.disconnect).not.toHaveBeenCalled();
  });

  it("does not leave an unhandled rejection when disconnecting the old client fails", async () => {
    const a = makeClientClass("A", { failDisconnect: true });
    await loadDbWith(a).then((m) => m.getDb());

    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const b = makeClientClass("B");
      const renewed = (await loadDbWith(b)).getDb();
      expect((renewed as unknown as { label: string }).label).toBe("B");
      await new Promise((resolve) => setTimeout(resolve, 20)); // let a stray rejection surface
    } finally {
      process.off("unhandledRejection", listener);
    }
    expect(a.plainCalls()).toBe(1);
    expect(unhandled).toEqual([]);
  });
});
