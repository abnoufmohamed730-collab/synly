import { expect, test } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test.describe("location permission persistence and map zoom", () => {
  test("asks once, zooms to 16 after Allow, and reuses the granted cache", async ({ browser }) => {
    test.skip(!email || !password, "Requires isolated test credentials");

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => {
      type Position = {
        coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null };
      };

      const position = {
        coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null },
      };

      const callsKey = "__synly_geo_calls";
      const readCalls = () => Number(sessionStorage.getItem(callsKey) ?? 0);
      const writeCalls = (value: number) => sessionStorage.setItem(callsKey, String(value));

      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition: (success: (position: Position) => void) => {
            writeCalls(readCalls() + 1);
            success(position);
          },
          watchPosition: (success: (position: Position) => void) => {
            success(position);
            return 1;
          },
          clearWatch: () => {},
        },
      });

      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: {
          query: (query: { name: string }) => {
            if (query.name !== "geolocation") return Promise.reject(new Error("Unsupported permission"));
            let raw: { permission?: string } | null = null;
            try {
              raw = JSON.parse(localStorage.getItem("synly:location:v1") ?? "null");
            } catch {
              raw = null;
            }
            const state = raw?.permission === "granted" ? "granted" : raw?.permission === "denied" ? "denied" : "prompt";
            return Promise.resolve({ state, onchange: null });
          },
        },
      });
    });

    const page = await context.newPage();
    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/user$/, { timeout: 30000 });

    const map = page.locator("[data-testid='maplibre-map']");
    const mapZoom = () => map.evaluate((element) => Number(element.dataset.zoom));
    await expect(page.locator(".maplibregl-canvas")).toBeVisible({ timeout: 30000 });
    await expect(page.locator(".leaflet-tile")).toHaveCount(0);
    const allow = page.getByRole("button", { name: /Allow|سماح/ });
    await expect(allow).toBeVisible({ timeout: 30000 });

    await allow.click();

    await expect.poll(mapZoom, { timeout: 30000 }).toBe(16);

    await expect(page.getByRole("button", { name: /Update location|تحديث الموقع/ })).toBeVisible();

    const callsAfterAllow = await page.evaluate(() => Number(sessionStorage.getItem("__synly_geo_calls") ?? 0));
    expect(callsAfterAllow).toBeGreaterThan(0);

    await page.reload();
    await expect(page).toHaveURL(/\/user$/);
    await expect(page.getByRole("button", { name: /Allow|سماح/ })).toHaveCount(0);
    await expect.poll(mapZoom, { timeout: 30000 }).toBe(16);

    const callsAfterReload = await page.evaluate(() => Number(sessionStorage.getItem("__synly_geo_calls") ?? 0));
    expect(callsAfterReload).toBe(callsAfterAllow);

    // Explicit refresh should request a fresh fix, re-center, and keep the zoom.
    await page.getByRole("button", { name: /Update location|تحديث الموقع/ }).click();
    await expect
      .poll(
        () => page.evaluate(() => Number(sessionStorage.getItem("__synly_geo_calls") ?? 0)),
        { timeout: 30000 },
      )
      .toBe(callsAfterReload + 1);
    await expect.poll(mapZoom, { timeout: 30000 }).toBe(16);
    // Let the refresh flight settle before simulating a pan.
    await page.waitForTimeout(1500);

    // Smart recenter: pan away, the button highlights, clicking flies back to
    // the user at LOCATION_ZOOM (16) and clears the highlight.
    const recenter = page.getByRole("button", { name: /My Location|موقعي/ });
    await expect(recenter).toBeVisible();
    const box = await map.boundingBox();
    expect(box).not.toBeNull();
    const startX = box!.x + box!.width / 2;
    const startY = box!.y + box!.height / 2;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX + 320, startY + 160, { steps: 10 });
    await page.mouse.up();
    await expect(recenter).toHaveClass(/ring-2/, { timeout: 10000 });
    await recenter.click();
    await expect.poll(mapZoom, { timeout: 30000 }).toBe(16);
    await expect(recenter).not.toHaveClass(/ring-2/, { timeout: 10000 });

    await context.close();
  });
});
