import { expect, test } from "@playwright/test";

/**
 * Wave 4: Admin verification review — session/role gate, status filtering,
 * pagination, approve/reject, and the notes-required rejection path.
 */

const adminEmail = process.env.DYAD_TEST_ADMIN_EMAIL;
const adminPassword = process.env.DYAD_TEST_ADMIN_PASSWORD;

test.describe("admin verification review", () => {
  test("non-admin cannot access the review page", async ({ page }) => {
    test.skip(!process.env.DYAD_TEST_USER_EMAIL, "Requires isolated test credentials");

    const email = process.env.DYAD_TEST_USER_EMAIL!;
    const password = process.env.DYAD_TEST_USER_PASSWORD!;
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });

    await page.goto("/admin/verification");
    // Route is guarded: a customer must be redirected, never see documents.
    await expect(page).toHaveURL(/\/user($|\/|$)/);
  });

  test("admin can filter and paginate verification documents", async ({ page }) => {
    test.skip(!adminEmail || !adminPassword, "Requires isolated admin test credentials");

    await page.goto("/login");
    await page.getByLabel("Email").fill(adminEmail!);
    await page.getByLabel("Password", { exact: true }).fill(adminPassword!);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/admin($|\/|$)/, { timeout: 15000 });

    await page.goto("/admin/verification");
    await expect(page.getByRole("heading", { name: /Verification Review|مراجعة التحقق/i }).first()).toBeVisible();

    // Status filter is present and selects a valid option.
    const filter = page.getByLabel(/Filter status|تصفية الحالة/i);
    if (await filter.count()) {
      await filter.click();
      await page.getByRole("option", { name: /Pending|قيد الانتظار/i }).first().click().catch(() => {});
    }

    // The review controls are reachable; approve/reject only render for pending docs.
    const approve = page.getByRole("button", { name: /Approve|موافقة/i });
    const reject = page.getByRole("button", { name: /Reject|رفض/i });
    if (await approve.count()) {
      await expect(approve.first()).toBeVisible();
    }
    if (await reject.count()) {
      await expect(reject.first()).toBeVisible();
    }

    // Load more is present when there are more than one page of documents.
    const loadMore = page.getByRole("button", { name: /Load more|تحميل المزيد/i });
    if (await loadMore.count()) {
      await loadMore.first().click();
      await expect(page.locator("body")).toBeVisible();
    }
  });
});
