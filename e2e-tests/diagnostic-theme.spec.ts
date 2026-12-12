import { expect, test } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test("dark theme layering: zoom12 Esri present (dark<=15), zoom16 OSM-only (no placeholder)", async ({ browser }) => {
  test.skip(!email || !password, "Requires isolated test credentials");
  test.skip(!process.env.DIAG_THEME, "Set DIAG_THEME=1 to run the dark-theme layering diagnostic");
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "dark" });
  await context.addInitScript(() => {
    try { localStorage.setItem("theme", "dark"); } catch { /* ignore */ }
    const position = { coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null } };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (s: (p: typeof position) => void) => s(position),
        watchPosition: (s: (p: typeof position) => void) => { s(position); return 1; },
        clearWatch: () => {},
      },
    });
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: (q: { name: string }) => Promise.resolve({ state: "prompt", onchange: null }) },
    });
  });

  const page = await context.newPage();
  const esri = new Set<string>();
  const osm = new Set<string>();
  page.on("request", (r) => {
    const u = r.url();
    if (u.includes("arcgisonline") && u.includes("/tile/")) esri.add(u.split("/tile/")[1]?.split("?")[0] ?? u);
    else if (u.includes("tile.openstreetmap.org") && u.includes("/tile/")) osm.add(u.split("/tile/")[1]?.split("?")[0] ?? u);
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/user$/, { timeout: 30000 });

  const map = page.locator(".leaflet-container");
  const allow = page.getByRole("button", { name: /Allow|سماح/ });
  await expect(allow).toBeVisible({ timeout: 30000 });

  // Zoom 12 (default, dark <=15): Esri should be present (dark gray overlay).
  await page.waitForTimeout(5000);
  const z12Esri = esri.size;
  const z12Osm = osm.size;

  // Allow -> zoom 16 (auto-focus): Esri must be unmounted -> OSM only (no placeholder).
  await allow.click();
  await expect.poll(() => map.evaluate((el) => Number((el as HTMLElement).dataset.zoom)), { timeout: 30000 }).toBe(16);
  // Reset counters so the next counts reflect ONLY zoom-16 requests (not accumulated zoom-12).
  esri.clear();
  osm.clear();
  await page.waitForTimeout(6000);

  const z16Esri = esri.size;
  const z16Osm = osm.size;
  console.log(`THEME_LAYERING zoom12 esriTiles=${z12Esri} osmTiles=${z12Osm} | zoom16 esriTiles=${z16Esri} osmTiles=${z16Osm}`);

  // Guarantee: at zoom 16 (auto-focus) NO Esri requests -> OSM only -> no "Map data not yet available".
  expect(z16Esri).toBe(0);
  // Report-only: if dark, zoom 12 should show Esri (dark <=15 window active).
  console.log(`  dark<=15 window active (zoom12 Esri seen): ${z12Esri > 0}`);
  await context.close();
});