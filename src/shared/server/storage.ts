import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getEnv } from "@/shared/server/env";

/**
 * Where uploaded files are kept. The rest of the app knows only this interface, so the local disk can be replaced
 * (for example by an object store) without a change in the features.
 */
export type Storage = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array<ArrayBuffer>>;
  remove(key: string): Promise<void>;
};

/** A key never comes from a client, and never holds a file name. */
export const newStorageKey = (): string => randomUUID();

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** One file for each key in one folder. */
export function createLocalStorage(directory: string): Storage {
  const path = (key: string) => {
    if (!KEY.test(key)) throw new Error("Not a storage key");
    return join(/* turbopackIgnore: true */ directory, key);
  };
  return {
    async put(key, bytes) {
      const file = path(key);
      await mkdir(directory, { recursive: true });
      await writeFile(file, bytes, { flag: "wx", mode: 0o600 }); // "wx": never overwrite
    },
    async get(key) {
      return new Uint8Array(await readFile(path(key)));
    },
    async remove(key) {
      await rm(path(key), { force: true });
    },
  };
}

/** The storage of this deployment. Without STORAGE_DIR (development only, see env.ts): .data/uploads. */
export function getStorage(): Storage {
  return createLocalStorage(getEnv().STORAGE_DIR ?? ".data/uploads");
}
