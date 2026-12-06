import { expect, test } from "@playwright/test";

/**
 * Wave 5: public legal and support pages.
 * Verifies /privacy, /terms and /support render in English (LTR) and
 * Arabic (RTL), expose clear links from the public welcome page, and do
 * not throw uncaught errors. These routes are public (no auth required),
 * so the suite is credential-independent and safe in CI.
 */

const LEGAL_PAGES = ["/privacy", "/terms", "/support"] as const;

test.describe("Legal and support pages", () => {
  for (const path of LEGAL_PAGES) {
    test(`${path} renders in English (LTR) without uncaught errors`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      await page.goto(path);
      await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("h1")).not.toHaveText("");
      // At least one section body is present.
      await expect(page.locator("main").first().locator("section").first()).toBeVisible();
      expect(pageErrors).toEqual([]);
    });

    test(`${path} renders in Arabic (RTL) when the locale is ar`, async ({ page }) => {
      await page.goto("/");
      await page.evaluate(() => localStorage.setItem("synly-locale", "ar"));
      await page.reload();
      await page.goto(path);

      await expect(page.locator("html")).toHaveAttribute("lang", /ar/);
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      await expect(page.locator("h1")).toBeVisible();
      await expect(page.locator("h1")).not.toHaveText("");
    });
  }

  test("welcome page exposes clear links to all legal pages", async ({ page }) => {
    await page.goto("/");
    for (const href of LEGAL_PAGES) {
      await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
    }
  });
});
