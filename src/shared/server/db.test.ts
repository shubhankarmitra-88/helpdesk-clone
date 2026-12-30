import { describe, expect, it } from "vitest";
import { createDb } from "@/shared/server/db";

describe("createDb", () => {
  it("fails with a clear message when the URL is missing", () => {
    expect(() => createDb(undefined)).toThrow(/DATABASE_URL is not set/);
    expect(() => createDb("")).toThrow(/DATABASE_URL is not set/);
  });

  it("does not connect until the first query", () => {
    // Port 1 is closed. Creating the client must still succeed.
    const db = createDb("postgresql://u:p@127.0.0.1:1/none");
    expect(db).toBeDefined();
  });
});
