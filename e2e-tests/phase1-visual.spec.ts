import { expect, test } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test("phase1 visual: theme tiles + controls", async ({ browser }) => {
  test.skip(!email || !password, "Requires isolated test credentials");

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const tileHints = new Set<string>();

  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("basemaps.cartocdn.com") || url.includes("tile.openstreetmap.org")) {
      const style = url.includes("dark_all") ? "dark" : url.includes("light_all") ? "light" : "osm";
      tileHints.add(`${style} ${url.split("/")[2]}`);
    }
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/user$/, { timeout: 30000 });

  const map = page.locator(".leaflet-container");
  await expect(map).toBeVisible({ timeout: 30000 });
  await expect(map).toHaveAttribute("data-zoom", /\d+/);
  await page.waitForTimeout(2500);
  await map.screenshot({ path: "test-results/phase1-dark.png" });

  const themeToggle = page.getByRole("button", { name: /toggle theme|تبديل المظهر/i });
  await themeToggle.click();
  await expect(map).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(3000);
  await map.screenshot({ path: "test-results/phase1-light.png" });

  console.log("TILE_HINTS", Array.from(tileHints).slice(0, 12).join(" | "));
  await context.close();
});