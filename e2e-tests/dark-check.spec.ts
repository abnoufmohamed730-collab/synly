import { test, expect } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test("dark mode uses CARTO Dark Matter vector style with no raster tiles or CSS filters", async ({ browser }) => {
  test.skip(!email || !password, "Requires isolated test credentials");
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => {
    type Position = { coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null } };
    const position = { coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null } };
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      getCurrentPosition: (s: (p: Position) => void) => s(position),
      watchPosition: (s: (p: Position) => void) => { s(position); return 1; },
      clearWatch: () => {},
    } });
    Object.defineProperty(navigator, "permissions", { configurable: true, value: {
      query: (q: { name: string }) => q.name === "geolocation"
        ? Promise.resolve({ state: "granted", onchange: null })
        : Promise.reject(new Error("x")),
    } });
  });
  const page = await context.newPage();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL(/\/user$/, { timeout: 30000 });

  const map = page.locator("[data-testid='maplibre-map']");
  const allow = page.getByRole("button", { name: /Allow|سماح/ });
  if (await allow.count()) {
    await allow.click();
    await expect.poll(() => map.evaluate((el) => Number(el.dataset.zoom)), { timeout: 30000 }).toBe(16);
  }

  await expect.poll(() => map.getAttribute("data-map-style"), { timeout: 30000 }).toContain("dark-matter-gl-style");
  await expect(page.locator(".maplibregl-canvas")).toBeVisible({ timeout: 30000 });
  await page.waitForTimeout(1500);

  const info = await page.evaluate(() => {
    const mapEl = document.querySelector("[data-testid='maplibre-map']") as HTMLElement | null;
    const canvas = document.querySelector(".maplibregl-canvas") as HTMLCanvasElement | null;
    const mapCs = mapEl ? getComputedStyle(mapEl) : null;
    const canvasCs = canvas ? getComputedStyle(canvas) : null;
    return {
      darkAncestor: mapEl?.closest(".map-dark") !== null,
      style: mapEl?.dataset.mapStyle ?? "",
      canvasPresent: Boolean(canvas),
      leafletTileCount: document.querySelectorAll(".leaflet-tile").length,
      canvasFilter: canvasCs?.filter ?? "no-canvas",
      canvasBlend: canvasCs?.mixBlendMode ?? "no-canvas",
      containerFilter: mapCs?.filter ?? "no-container",
      containerBlend: mapCs?.mixBlendMode ?? "no-container",
    };
  });
  console.log("DARK_CHECK " + JSON.stringify(info));
  expect(info.darkAncestor).toBe(true);
  expect(info.style).toContain("dark-matter-gl-style");
  expect(info.leafletTileCount).toBe(0);
  expect(info.canvasPresent).toBe(true);
  expect(info.canvasFilter).toBe("none");
  expect(info.canvasBlend).toBe("normal");
  expect(info.containerFilter).toBe("none");
  expect(info.containerBlend).toBe("normal");
  await context.close();
});
