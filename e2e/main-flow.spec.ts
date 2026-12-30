import { expect, ready, signInAs, test } from "./fixtures";

// The main flow through every role. Unit and integration tests call the functions; only this shows that the pages,
// the buttons, the API routes and the session work together.
test("a request goes from raised to done", async ({ page }) => {
  const title = "End-to-end test";
  let address = "";
  // Only the ticket itself: other pages and filter lists use the same words.
  const ticket = page.getByRole("article");

  await test.step("the requester raises it", async () => {
    await signInAs(page, "rita.requester@helpdesk.test");
    await page.goto("/tickets/new");
    // Hardware needs an approval, so the flow goes through every role.
    await (await ready(page.getByRole("radio", { name: "Hardware Request" }))).check({ force: true });
    await page.getByRole("radio", { name: "Laptop" }).check({ force: true });
    await page.getByLabel("Title").fill(title);
    await page.getByLabel("Describe it").fill("Made by the end-to-end test");
    await page.getByLabel("Justification").fill("Made by the end-to-end test");
    await page.getByRole("button", { name: "Submit request" }).click();
    await expect(page.getByText("is submitted.")).toBeVisible();
    await page.getByRole("link", { name: title }).click();
    await page.waitForURL(/\/tickets\/TN-\d+$/);
    await expect(ticket.getByText("Waiting for Approval")).toBeVisible();
    address = new URL(page.url()).pathname;
  });

  await test.step("the manager approves", async () => {
    await signInAs(page, "maya.manager@helpdesk.test");
    await page.goto(address);
    await (await ready(page.getByRole("button", { name: "Approve" }))).click();
    await expect(ticket.getByText("Pending Assignment").first()).toBeVisible();
  });

  await test.step("an agent picks it up from the queue and writes an internal note", async () => {
    await signInAs(page, "ira.it@helpdesk.test");
    await page.goto("/queue");
    await page.getByRole("link", { name: title }).click();
    await (await ready(page.getByRole("button", { name: "Pick up" }))).click();
    await expect(ticket.getByText("picked up the request")).toBeVisible();
    await (await ready(page.getByRole("radio", { name: "Internal note (team only)" }))).check();
    await page.getByRole("textbox", { name: "Write a comment" }).fill("INTERNAL-ONLY-NOTE");
    await page.getByRole("button", { name: "Add internal note" }).click();
    await expect(ticket.getByText("INTERNAL-ONLY-NOTE")).toBeVisible();
  });

  await test.step("the agent starts and resolves it", async () => {
    await (await ready(page.getByRole("button", { name: "Start work" }))).click();
    await expect(ticket.getByText("Being Worked On").first()).toBeVisible();
    await (await ready(page.getByRole("button", { name: "Mark resolved" }))).click();
    await expect(ticket.getByText("changed the status to Resolved")).toBeVisible();
  });

  await test.step("the requester never gets the internal note, and closes the request", async () => {
    await signInAs(page, "rita.requester@helpdesk.test");
    await page.goto(address);
    await expect(page.getByRole("button", { name: "Yes, it is fixed" })).toBeVisible();
    expect(await page.content()).not.toContain("INTERNAL-ONLY-NOTE");
    await (await ready(page.getByRole("button", { name: "Yes, it is fixed" }))).click();
    await expect(ticket.getByText("changed the status to Done")).toBeVisible();
  });
});
