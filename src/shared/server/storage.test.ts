import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLocalStorage, newStorageKey } from "@/shared/server/storage";

describe("local storage", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "helpdesk-storage-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes, reads and removes a file, byte for byte, in a folder that it makes", async () => {
    const storage = createLocalStorage(join(dir, "not-yet"));
    const key = newStorageKey();
    const bytes = new Uint8Array([0, 255, 10, 13, 0]);
    await storage.put(key, bytes);
    expect(new Uint8Array(await storage.get(key))).toEqual(bytes);
    await storage.remove(key);
    await expect(storage.get(key)).rejects.toThrow();
    await storage.remove(key); // removing twice is not an error
  });

  it("never overwrites a file", async () => {
    const storage = createLocalStorage(dir);
    const key = newStorageKey();
    await storage.put(key, new Uint8Array([1]));
    await expect(storage.put(key, new Uint8Array([2]))).rejects.toThrow();
  });

  it("accepts only the keys that it makes, so nothing outside the folder is reachable", async () => {
    const storage = createLocalStorage(dir);
    for (const key of ["../x", "a/b", "/etc/passwd", "", ".", "x".repeat(36), `../${newStorageKey()}`]) {
      await expect(storage.put(key, new Uint8Array([1])), key).rejects.toThrow(/key/i);
      await expect(storage.get(key), key).rejects.toThrow(/key/i);
      await expect(storage.remove(key), key).rejects.toThrow(/key/i);
    }
    expect(await readdir(dir)).toEqual([]);
  });
});
