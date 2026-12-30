import { describe, expect, it } from "vitest";
import { createDb } from "@/server/db";

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("database client (integration)", () => {
  // Found by the end-to-end test: "Pick up" answered 500, "Unable to start a transaction in the given time".
  it("waits for a busy database instead of failing a change after 2 seconds", async () => {
    const db = createDb(url, { max: 1 }); // one connection, so the second transaction has to wait
    try {
      let holding = () => {};
      const held = new Promise<void>((resolve) => (holding = resolve));
      const slow = db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT 1`;
        holding();
        await tx.$executeRaw`SELECT pg_sleep(3)`;
      });
      await held;
      await expect(db.$transaction(async (tx) => tx.$queryRaw<{ n: number }[]>`SELECT 2 AS n`)).resolves.toEqual([{ n: 2 }]);
      await slow;
    } finally {
      await db.$disconnect();
    }
  }, 20000);
});
