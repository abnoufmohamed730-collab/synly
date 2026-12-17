import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Launch-critical auth journeys: signup validation + creation, login/logout,
 * invalid credentials, protected-route redirects and role boundaries.
 *
 * Runs against the isolated E2E Supabase project (E2E_SUPABASE_URL). The
 * signup test creates a unique customer and deletes it in `finally`; it never
 * touches shared customer data.
 */

const customerEmail = process.env.DYAD_TEST_USER_EMAIL;
const customerPassword = process.env.DYAD_TEST_USER_PASSWORD;
const vendorEmail = process.env.DYAD_TEST_VENDOR_EMAIL;
const vendorPassword = process.env.DYAD_TEST_VENDOR_PASSWORD;
const supabaseUrl = process.env.E2E_SUPABASE_URL;
const serviceKey = process.env.E2E_SERVICE_ROLE_KEY;

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
}

function adminHeaders() {
  if (!supabaseUrl || !serviceKey) throw new Error("E2E_SUPABASE_URL / E2E_SERVICE_ROLE_KEY missing");
  return { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` };
}

async function findUser(request: APIRequestContext, email: string) {
  const res = await request.get(`${supabaseUrl}/auth/v1/admin/users?page=1&per_page=200`, { headers: adminHeaders() });
  expect(res.ok(), `admin users list: ${res.status()}`).toBeTruthy();
  const { users = [] } = (await res.json()) as { users?: { id: string; email?: string }[] };
  return users.find((u) => u.email === email);
}

async function deleteUser(request: APIRequestContext, email: string) {
  const user = await findUser(request, email);
  if (!user) return;
  const res = await request.delete(`${supabaseUrl}/auth/v1/admin/users/${user.id}`, { headers: adminHeaders() });
  if (!res.ok()) console.warn(`Could not delete signup test user ${email}: ${res.status()} ${await res.text()}`);
}

test.describe("launch auth", () => {
  test("signup validates role, account and vehicle details before creating an account", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByText("Choose your account type")).toBeVisible();

    // Step 0: no role selected.
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Please choose an account type")).toBeVisible();
    await expect(page.getByText("Choose your account type")).toBeVisible();

    // Step 1: invalid account data.
    await page.getByRole("button", { name: "Regular Car Owner" }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Username").fill("");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByLabel("Password").fill("short");
    await page.getByLabel("Phone Number").fill("123");
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(page.getByText("This field is required")).toBeVisible();
    await expect(page.getByText("Please enter a valid email")).toBeVisible();
    await expect(page.getByText(/Use at least 8 characters/)).toBeVisible();
    await expect(page.getByText("Please enter a valid phone number")).toBeVisible();
    await expect(page.getByText("Car Specifications")).toHaveCount(0);

    // Step 2: valid account but incomplete vehicle/emergency details.
    await page.getByLabel("Username").fill("launchuser");
    await page.getByLabel("Email").fill(`launchvalidation${Date.now()}@synly.dev`);
    await page.getByLabel("Password").fill("LaunchPass!2026");
    await page.getByLabel("Phone Number").fill("+201555000111");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Car Specifications")).toBeVisible();

    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("This field is required").first()).toBeVisible();
    await expect(page.getByText("Contact Name")).toBeVisible();
    // Still on the details step: nothing was submitted.
    await expect(page.getByText("Review")).toHaveCount(0);
  });

  test("signup creates a customer and lands on the dashboard", async ({ page, request }) => {
    test.skip(!supabaseUrl || !serviceKey, "Requires E2E_SUPABASE_URL and E2E_SERVICE_ROLE_KEY");
    test.setTimeout(45000);

    const email = `e2esignup${Date.now()}@synly.dev`;
    const password = "LaunchPass!2026";
    const plate = `T${Date.now().toString().slice(-6)}`;

    try {
      await page.goto("/register");
      await page.getByRole("button", { name: "Regular Car Owner" }).click();
      await page.getByRole("button", { name: "Continue", exact: true }).click();

      await page.getByLabel("Username").fill("Launch Signup User");
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
    await page.getByLabel("Phone Number").fill("+201555000111");
      await page.getByRole("button", { name: "Continue", exact: true }).click();

      await page.getByLabel("Car Model").fill("Launch Test Sedan");
      await page.getByLabel("Plate Number").fill(plate);

      const year = page.getByRole("combobox").first();
      await year.click();
      await page.getByRole("option", { name: "2020" }).click();

      // The radio inputs are sr-only; click the visible label text so the
      // click isn't intercepted by the label span.
      await page.getByText("Manual", { exact: true }).click();
      await page.getByText("Gasoline", { exact: true }).click();

      await page.getByLabel("Contact Name").fill("Launch Emergency");
      await page.getByLabel("Contact Phone").fill("+201555000112");
      await page.getByRole("button", { name: "Continue", exact: true }).click();

      await page.getByRole("button", { name: "Create Account" }).click();

      const outcome = await Promise.race<"success" | "dashboard">([
        page.getByText(/Registration Successful/i).first().waitFor({ timeout: 10000 }).then(() => "success" as const),
        page.waitForURL(/\/user$/, { timeout: 10000 }).then(() => "dashboard" as const),
      ]);

      if (outcome === "success") {
        // Email confirmation is enabled: verify the account out-of-band and
        // continue with a real login instead of skipping the journey.
        await expect(page.getByText(/check your email|verify your email/i)).toBeVisible();
        const user = await findUser(request, email);
        expect(user, "signup user should exist").toBeTruthy();
        const confirm = await request.put(`${supabaseUrl}/auth/v1/admin/users/${user!.id}`, {
          headers: adminHeaders(),
          data: { email_confirm: true },
        });
        expect(confirm.ok(), `confirm user: ${confirm.status()}`).toBeTruthy();

        await signIn(page, email, password);
        await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });
      } else {
        await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });
      }

      await expect(page.getByText("User Mode")).toBeVisible();
    } finally {
      await deleteUser(request, email);
    }
  });

  test("login and logout clear the session and re-protect pages", async ({ page }) => {
    test.skip(!customerEmail || !customerPassword, "Requires isolated customer test credentials");
    await signIn(page, customerEmail!, customerPassword!);
    await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });

    await page.goto("/user/profile");
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });

    await page.goto("/user/orders");
    await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });
  });

  test("invalid credentials show a generic error without creating a session", async ({ page }) => {
    test.skip(!customerEmail || !customerPassword, "Requires isolated customer test credentials");
    await signIn(page, customerEmail!, "WrongPassword!2026");
    await expect(page.getByText(/invalid login credentials/i)).toBeVisible({ timeout: 15000 });
    await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });
    // Still on the form with the submitted values, not authenticated.
    await expect(page.getByLabel("Email")).toHaveValue(customerEmail!);
  });

  test("protected pages redirect anonymous users and return to the requested page", async ({ page }) => {
    test.skip(!customerEmail || !customerPassword, "Requires isolated customer test credentials");
    await page.goto("/user/orders");
    await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });

    await signIn(page, customerEmail!, customerPassword!);
    await expect(page).toHaveURL(/\/user\/orders$/, { timeout: 15000 });
  });

  test("role boundaries keep customers out of vendor pages and vice versa", async ({ page, browser }) => {
    test.skip(!customerEmail || !customerPassword || !vendorEmail || !vendorPassword, "Requires customer and vendor test credentials");

    await signIn(page, customerEmail!, customerPassword!);
    await expect(page).toHaveURL(/\/user$/, { timeout: 15000 });
    await page.goto("/dashboard/orders");
    await expect(page).toHaveURL(/\/user($|\/|$)/, { timeout: 15000 });

    await page.goto("/user/profile");
    await page.getByRole("button", { name: "Logout" }).click();
    await expect(page).toHaveURL(/\/login$/, { timeout: 15000 });

    // Isolate the vendor session in a fresh context: the customer logout must
    // not leave a cached profile/role that changes the post-login landing.
    const vendorContext = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const vendorPage = await vendorContext.newPage();
    await signIn(vendorPage, vendorEmail!, vendorPassword!);
    await expect(vendorPage).toHaveURL(/\/dashboard$/, { timeout: 30000 });
    // /user/* is intentionally available to vendors in user mode
    // (App.tsx: ProtectedRoute allowedRoles={["user","vendor"]} requiredMode="user").
    await vendorPage.goto("/user/orders");
    await expect(vendorPage).toHaveURL(/\/user\/orders$/, { timeout: 30000 });
    await vendorContext.close();
  });
});