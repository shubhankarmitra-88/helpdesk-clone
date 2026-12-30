import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";
import pg from "pg";
import { BASE_URL, testDatabaseUrl } from "./env";

const COOKIE = "authjs.session-token";

async function userId(email: string): Promise<string> {
  const db = new pg.Client({ connectionString: testDatabaseUrl() });
  await db.connect();
  try {
    const { rows } = await db.query<{ id: string }>('SELECT id FROM "User" WHERE email = $1', [email]);
    if (!rows[0]) throw new Error(`No seeded user ${email}`);
    return rows[0].id;
  } finally {
    await db.end();
  }
}

/** Replaces the session: the page is now this seeded person. */
export async function signInAs(page: Page, email: string) {
  const value = await encode({ token: { sub: await userId(email) }, secret: process.env.E2E_AUTH_SECRET!, salt: COOKIE });
  await page.context().clearCookies();
  await page.context().addCookies([{ name: COOKIE, value, url: BASE_URL, httpOnly: true }]);
}

/** Every test also fails when the browser logs an error or a request fails on the server. */
export const test = base.extend<{ noErrors: void }>({
  noErrors: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
      page.on("response", (response) => response.status() >= 500 && problems.push(`${response.status()} ${response.url()}`));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/**
 * Waits until React has taken over this element. The server sends the HTML first; a click before that moment does
 * nothing, so a test that does not wait fails now and then.
 */
export async function ready(element: Locator): Promise<Locator> {
  await expect.poll(() => element.evaluate((e) => Object.keys(e).some((key) => key.startsWith("__reactProps"))).catch(() => false), { timeout: 15_000 }).toBe(true);
  return element;
}
