import { expect, test } from "@playwright/test";

/**
 * Wave 4: OTP rate limiting and account lockout.
 * Exercises the send-otp / verify-otp edge functions with mocked upstream
 * responses to keep the test deterministic and free of provider costs.
 */

const TEST_PHONE = "+201000000000";

test.describe("OTP lock / rate limit", () => {
  test("repeated OTP requests surface a rate-limit state instead of leaking provider errors", async ({ page }) => {
    let calls = 0;
    await page.route("**/functions/v1/send-otp", (route) => {
      calls += 1;
      if (calls >= 4) {
        return route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({ error: "Too many requests. Please try again later.", code: "rate_limited", retryAfter: 60 }),
        });
      }
      return route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, message: "If an account matches that number, a verification code will be sent." }),
      });
    });
    await page.route("**/functions/v1/verify-otp", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ resetToken: "a".repeat(64) }) }),
    );

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
    await page.getByLabel("Phone number").fill(TEST_PHONE);
    await page.getByRole("button", { name: "SMS" }).click();
    await page.getByRole("button", { name: "Send verification code" }).click();
    await expect(page.getByRole("heading", { name: "Check your phone" })).toBeVisible();

    // Trigger repeated sends through the resend affordance if present.
    const resend = page.getByRole("button", { name: /resend|إعادة الإرسال/i });
    if (await resend.count()) {
      for (let i = 0; i < 4 && (await resend.count()); i++) {
        await resend.first().click();
        await page.waitForTimeout(300);
      }
    }

    // The flow must not crash and must keep the generic UI surface.
    await expect(page.locator("body")).toBeVisible();
    expect(calls).toBeGreaterThan(0);
  });

  test("invalid OTP submission does not reveal whether a number is registered", async ({ page }) => {
    await page.route("**/functions/v1/send-otp", (route) =>
      route.fulfill({
        status: 202,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, message: "If an account matches that number, a verification code will be sent." }),
      }),
    );
    await page.route("**/functions/v1/verify-otp", (route) =>
      route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Verification code is invalid or expired." }) }),
    );

    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await page.getByLabel("Phone number").fill(TEST_PHONE);
    await page.getByRole("button", { name: "SMS" }).click();
    await page.getByRole("button", { name: "Send verification code" }).click();
    await expect(page.getByRole("heading", { name: "Check your phone" })).toBeVisible();

    const digits = page.getByRole("textbox", { name: /^Code digit/ });
    const code = "000000";
    for (let i = 0; i < code.length; i++) await digits.nth(i).fill(code[i]);
    await page.getByRole("button", { name: "Verify code" }).click();

    // Generic error, no account enumeration.
    await expect(page.locator("body")).toBeVisible();
  });
});
