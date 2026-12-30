import { createHash, randomBytes } from "node:crypto";
import { expect, ready, signInAs, test } from "./fixtures";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

// Only a real server shows what happens to a large body: Next.js and proxy.ts sit in front of the route.
test("a large file arrives complete, and can be downloaded and removed", async ({ page }) => {
  // Over 10 MB on purpose: that is where Next.js cuts a body that goes through proxy.ts.
  const big = randomBytes(12 * 1024 * 1024);
  await signInAs(page, "rita.requester@helpdesk.test");
  const created = await page.request.post("/api/tickets", { data: { categoryKey: "vpn", subCategoryKey: "wifi", title: "With a file", description: "d" } });
  expect(created.status()).toBe(201);
  const code: string = (await created.json()).ticket.code;

  await page.goto(`/tickets/${code}`);
  const files = page.getByRole("list", { name: "Files" });
  await (await ready(page.locator('input[type="file"]'))).setInputFiles({ name: "big log.txt", mimeType: "text/plain", buffer: big });
  const link = files.getByRole("link", { name: "big log.txt" });
  await expect(link).toBeVisible({ timeout: 30_000 });
  await expect(files.getByText("12.0 MB")).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe("big log.txt");
  const response = await page.request.get((await link.getAttribute("href"))!);
  expect(hash(await response.body())).toBe(hash(big));

  const refused = await page.request.post(`/api/tickets/${code}/attachments?name=tool.exe`, { headers: { "content-type": "application/octet-stream" }, data: Buffer.from("MZ") });
  expect(refused.status()).toBe(415);

  await files.getByRole("button", { name: "Remove" }).click();
  await files.getByRole("button", { name: "Yes, remove" }).click();
  await expect(link).toBeHidden();

  await page.context().clearCookies();
  const anonymous = await page.request.post(`/api/tickets/${code}/attachments?name=a.txt`, { headers: { "content-type": "application/octet-stream" }, data: Buffer.from("x") });
  expect(anonymous.status()).toBe(401);
});
