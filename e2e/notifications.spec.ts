import { expect, ready, signInAs, test } from "./fixtures";

// The bell is in the side bar, which stays on screen between pages: only a real browser shows that it updates.
test("the approver sees a new request under the bell, opens it, and it is then read", async ({ page }) => {
  await signInAs(page, "rita.requester@helpdesk.test");
  const created = await page.request.post("/api/tickets", { data: { categoryKey: "hardware", subCategoryKey: "laptop", title: "Bell check", description: "d", extra: { justification: "j" } } });
  expect(created.status()).toBe(201);
  const code: string = (await created.json()).ticket.code;

  await page.context().clearCookies();
  await signInAs(page, "maya.manager@helpdesk.test");
  await page.goto("/");
  const bell = await ready(page.getByRole("button", { name: /^Notifications, \d+ unread$/ }));
  await bell.click();
  await page.getByRole("list", { name: "Notifications" }).getByRole("link", { name: new RegExp(`${code} waits for your approval`) }).click();
  await expect(page).toHaveURL(new RegExp(`/tickets/${code}$`));
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeHidden();

  await (await ready(page.getByRole("button", { name: /^Notifications/ }))).click();
  await expect(page.getByRole("link", { name: new RegExp(`${code} waits for your approval`) })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(`${code}.*Unread`) })).toHaveCount(0);
});
