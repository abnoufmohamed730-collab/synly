import { expect, test } from "@playwright/test";

const SESSION_USER = {
  id: "11111111-1111-4111-8111-111111111111",
  aud: "authenticated",
  role: "authenticated",
  email: "recovery@example.com",
  user_metadata: {},
  app_metadata: {},
  created_at: "2026-01-01T00:00:00.000Z",
};

const SESSION = {
  access_token: "test-access-token",
  token_type: "bearer",
  expires_in: 3600,
  refresh_token: "test-refresh-token",
  user: SESSION_USER,
};

const PROFILE = {
  id: "22222222-2222-4222-8222-222222222222",
  user_id: SESSION_USER.id,
  role: "user",
  display_name: "Recovery User",
  phone_e164: null,
  locale: "en",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

test.beforeEach(async ({ page }) => {
  // Stub every Supabase auth/REST call these flows can make so the spec is
  // local-safe and never sends real email.
  await page.addInitScript(() => localStorage.setItem("synly-locale", "en"));
  await page.route("**/auth/v1/recover**", (route) => route.fulfill({ status: 200, json: {} }));
  await page.route("**/auth/v1/token**", (route) => route.fulfill({ status: 200, json: SESSION }));
  await page.route("**/auth/v1/verify**", (route) => route.fulfill({ status: 200, json: SESSION }));
  await page.route("**/auth/v1/user**", (route) => {
    if (route.request().method() === "PUT") return route.fulfill({ status: 200, json: SESSION_USER });
    return route.fulfill({ status: 404, json: { error: "not found" } });
  });
  await page.route("**/auth/v1/logout**", (route) => route.fulfill({ status: 200, json: {} }));
  await page.route("**/rest/v1/profiles**", (route) => route.fulfill({ status: 200, json: PROFILE }));
  await page.route("**/rest/v1/user_preferences**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/rest/v1/vehicles**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/rest/v1/emergency_contacts**", (route) => route.fulfill({ status: 200, json: [] }));
  await page.route("**/rest/v1/service_centers**", (route) => route.fulfill({ status: 200, json: [] }));
});

test("requests an email reset link, then validates and applies a new password", async ({ page }) => {
  await page.goto("/forgot-password");

  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email address").fill("recovery@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();

  await expect(page.getByText(/If an account exists for recovery@example\.com/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open reset page" })).toBeVisible();

  // Clicking the email link would land on /reset-password?code=... with the PKCE
  // verifier stored by resetPasswordForEmail; the token exchange is mocked.
  await page.goto("/reset-password?code=test-recovery-code");

  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible({ timeout: 15000 });

  // Too short / missing character classes.
  await page.getByLabel("New password", { exact: true }).fill("Short1!");
  await page.getByLabel("Confirm new password", { exact: true }).fill("Short1!");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText(/Use at least 8 characters/)).toBeVisible();

  // Mismatched confirmation.
  await page.getByLabel("New password", { exact: true }).fill("StrongPass123!");
  await page.getByLabel("Confirm new password", { exact: true }).fill("StrongPass123");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByText("The passwords do not match.")).toBeVisible();

  // Valid submission reaches the success state and returns to sign-in.
  await page.getByLabel("Confirm new password", { exact: true }).fill("StrongPass123!");
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page.getByRole("heading", { name: "Password updated" })).toBeVisible({ timeout: 15000 });

  await page.getByRole("button", { name: "Sign in now" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("shows an expired/invalid link and offers a way to request a new one", async ({ page }) => {
  await page.goto("/reset-password");

  await expect(page.getByRole("heading", { name: "Link expired or invalid" })).toBeVisible({ timeout: 15000 });
  await page.getByRole("link", { name: "Request a new link" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
});

test("accepts a 6-digit recovery code instead of the email link", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill("recovery@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();

  await page.getByRole("button", { name: "I have a 6-digit code instead" }).click();
  await page.getByLabel("Verification code").fill("123456");
  await page.getByRole("button", { name: "Verify code" }).click();

  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible({ timeout: 15000 });
});

test("forwards recovery links from /auth/callback to /reset-password", async ({ page }) => {
  await page.goto("/auth/callback?code=test-callback-code&type=recovery");

  await expect(page).toHaveURL(/\/reset-password$/, { timeout: 15000 });
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible({ timeout: 15000 });
});

test("renders the email recovery flow in Arabic with RTL", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("synly-locale", "ar"));
  await page.goto("/forgot-password");

  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { name: "إعادة تعيين كلمة المرور" })).toBeVisible();

  await page.getByLabel("البريد الإلكتروني").fill("recovery@example.com");
  await page.getByRole("button", { name: "إرسال رابط إعادة التعيين" }).click();
  await expect(page.getByText(/إذا كان هناك حساب بهذا البريد/)).toBeVisible();
});

test("surfaces Supabase rate limiting with a clear message", async ({ page }) => {
  // Registered after beforeEach so it takes precedence over the success mock.
  await page.route("**/auth/v1/recover**", (route) =>
    route.fulfill({ status: 429, json: { error: "over_request_rate_limit" } }),
  );
  await page.goto("/forgot-password");

  await page.getByLabel("Email address").fill("recovery@example.com");
  await page.getByRole("button", { name: "Send reset link" }).click();

  await expect(page.getByText("Too many requests. Please wait a minute and try again.")).toBeVisible();
});