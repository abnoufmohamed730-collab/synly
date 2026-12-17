import { expect, test } from "@playwright/test";

test("create and track a service request", async ({ page }) => {
  const email = process.env.DYAD_TEST_USER_EMAIL;
  const password = process.env.DYAD_TEST_USER_PASSWORD;
  expect(email, "Dyad should provide an isolated Supabase test email").toBeTruthy();
  expect(password, "Dyad should provide an isolated Supabase test password").toBeTruthy();

  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });

  await page.goto("/user/requests");
  await page.getByRole("button", { name: "New Request" }).click();
  const description = `Playwright test: roadside battery service ${Date.now()}`;
  await page.getByLabel("Describe the issue").fill(description);
  await page.getByLabel("Latitude").fill("30.0444");
  await page.getByLabel("Longitude").fill("31.2357");
  await page.getByRole("button", { name: "Send request" }).click();

  // The request RPC can take a few seconds; wait for the dialog to close
  // before asserting the success toast, otherwise a slow-but-successful
  // request fails on a fixed 5s window.
  await expect(page.getByRole("dialog")).toBeHidden({ timeout: 20000 });
  await expect(page.getByText("Your service request was sent.")).toBeVisible({ timeout: 10000 });
  const requestCard = page.locator("div.glass-card").filter({ hasText: description });
  await expect(requestCard).toBeVisible();
  await expect(requestCard).toContainText("Pending");

  // Pending requests are tracked, not cancelled from the list; the tracking
  // dialog is the read/update surface for the request.
  await requestCard.getByRole("button", { name: "Track" }).click();
  const trackingDialog = page.getByRole("dialog");
  await expect(trackingDialog).toBeVisible();
  // NOTE: the tracking panel is currently a stub ("Pending Live request
  // tracking" + Close); it does not render the request, its status, or a
  // cancel action. Asserting the real surface here and flagging the gap.
  await expect(trackingDialog).toContainText(/request tracking/i);
  const closeButton = trackingDialog.getByRole("button", { name: "Close" }).first();
  await expect(closeButton).toBeVisible();
  await closeButton.click();
  await expect(trackingDialog).toBeHidden();
});
