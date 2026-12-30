import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { testDatabaseUrl } from "./env";
import { expect, ready, signInAs, test } from "./fixtures";

/** What the worker does when it sends the email: a random token, only its hash in the database. */
async function mailedLink(code: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const db = new pg.Client({ connectionString: testDatabaseUrl() });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "ApprovalLink" (id, "tokenHash", "ticketId", "approverId", "createdAt", "expiresAt")
       SELECT gen_random_uuid(), $1, id, "approverId", now() AT TIME ZONE 'utc', (now() AT TIME ZONE 'utc') + interval '72 hours' FROM "Ticket" WHERE code = $2`,
      [createHash("sha256").update(token).digest("hex"), code],
    );
  } finally {
    await db.end();
  }
  return `/a/${token}`;
}

test("an approver approves from the email link without signing in, once", async ({ page }) => {
  await signInAs(page, "rita.requester@helpdesk.test");
  const created = await page.request.post("/api/tickets", { data: { categoryKey: "hardware", subCategoryKey: "laptop", title: "Approve by email", description: "d", extra: { justification: "j" } } });
  expect(created.status()).toBe(201);
  const code: string = (await created.json()).ticket.code;
  const link = await mailedLink(code);
  await page.context().clearCookies();

  // Opening the link (as a mail scanner does) changes nothing.
  await page.goto(link);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Approve by email" })).toBeVisible();
  await (await ready(page.getByRole("button", { name: "Approve" }))).click();
  await expect(page.getByText(`${code} is approved.`)).toBeVisible();

  await page.goto(link);
  await expect(page.getByText("This link no longer works.")).toBeVisible();
});
