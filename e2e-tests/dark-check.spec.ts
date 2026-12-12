import { test, expect } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test("per-tile dark filter applied in dark mode at z16", async ({ browser }) => {
  test.skip(!email || !password, "Requires isolated test credentials");
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    type Position = { coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null } };
    const position = { coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null } };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: (s: (p: Position) => void) => s(position),
      watchPosition: (s: (p: Position) => void) => { s(position); return 1; }, clearWatch: () => {} } });
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: (q: { name: string }) => q.name === "geolocation" ? Promise.resolve({ state: "granted", onchange: null }) : Promise.reject(new Error("x")) } });
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL(/\/user$/, { timeout: 30000 });
  const map = page.locator(".leaflet-container");
  const allow = page.getByRole("button", { name: /Allow|سماح/ });
  if (await allow.count()) { await allow.click(); await expect(map).toHaveAttribute("data-zoom", "16", { timeout: 30000 }); }
  await page.waitForTimeout(3000);
  // Wait for tiles to load (like the diagnostic's settle) before measuring.
  await page.waitForFunction(() => {
    const tiles = Array.from(document.querySelectorAll(".leaflet-tile")) as HTMLImageElement[];
    const loaded = tiles.filter((t) => t.complete && (t.currentSrc || t.naturalWidth > 0));
    return loaded.length > 0;
  }, null, { timeout: 20000 });
  await page.waitForTimeout(1000);
  const info = await page.evaluate(() => {
    const wrap = document.querySelector("[data-testid='location-picker'], .leaflet-container") as HTMLElement;
    const el: HTMLElement | null = wrap?.closest?.(".map-dark") ?? null;
    const darkAncestor = el !== null;
    // Pick a LOADED tile image (has a source) and read its computed filter.
    const imgs = Array.from(document.querySelectorAll(".leaflet-tile")) as HTMLImageElement[];
    const loaded = imgs.find((t) => t.complete && (t.currentSrc || t.naturalWidth > 0)) ?? imgs[0];
    const filter = loaded ? getComputedStyle(loaded).filter : "no-tile";
    const paneFilter = getComputedStyle(document.querySelector(".leaflet-tile-pane") ?? document.body).filter;
    const url = loaded?.currentSrc ?? "";
    return { darkAncestor, filter, paneFilter, tileUrl: url.slice(0, 80), tileCount: imgs.length, loadedCount: imgs.filter((t) => t.complete && (t.currentSrc || t.naturalWidth > 0)).length };
  });
  console.log("DARK_CHECK " + JSON.stringify(info));
  expect(info.filter).not.toBe("none");
  expect(info.paneFilter).toBe("none");
  await context.close();
});
