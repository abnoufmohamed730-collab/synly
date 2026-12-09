import { expect, test } from "@playwright/test";

/**
 * Sign in with Google: verifies the OAuth entry point and its Arabic/RTL label
 * without starting a redirect (which requires Google/Supabase provider setup).
 * The email/password form must remain separately addressable.
 */
test.describe("Sign in with Google", () => {
  test("shows the Google option in English", async ({ page }) => {
    await page.goto("/login");

    await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in with Google", exact: true })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Sign In", exact: true })).toBeVisible();
  });

  test("shows the Google option in Arabic under RTL", async ({ page }) => {
    await page.goto("/login");
    await page.evaluate(() => localStorage.setItem("synly-locale", "ar"));
    await page.reload();

    await expect(page.locator("html")).toHaveAttribute("lang", /ar/);
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.getByRole("button", { name: "تسجيل الدخول باستخدام Google", exact: true })).toBeVisible();
  });
});