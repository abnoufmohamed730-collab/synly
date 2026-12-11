import { expect, test } from "@playwright/test";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

test("phase3 route: select a center, see the route badge, fit/clear work", async ({ browser }) => {
  test.skip(!email || !password, "Requires isolated test credentials");
  test.setTimeout(60000);

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    type Position = {
      coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null };
    };
    const position = { coords: { latitude: 30.058, longitude: 31.258, accuracy: 20, heading: null, speed: null } };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success: (position: Position) => void) => success(position),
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
          if (query.name !== "geolocation") return Promise.reject(new Error("Unsupported"));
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
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text());
  });

  // Mock the nearby-centers RPC (dashboard returns a fake center near the mocked
  // location) and OSRM (route resolves deterministically) to exercise the full
  // route flow without touching the DB or relying on live network.
  await page.route("**/rest/v1/rpc/search_nearby_centers**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{
      id: "test-center-1", name: "Test Garage", service_type: "Garage",
      latitude: 30.06, longitude: 31.26, distance_km: 3.0, open_now: true,
    }]) }),
  );
  await page.route("**/route/**", (route) => {
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      code: "Ok",
      routes: [{ distance: 3000, duration: 300, geometry: { coordinates: [[30.058, 31.258], [30.06, 31.26]] } }],
    }) });
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/user$/, { timeout: 30000 });

  const map = page.locator(".leaflet-container");
  await expect(map).toBeVisible({ timeout: 30000 });

  // Grant location permission (mirrors the passing location-map e2e) so the
  // live marker and nearby centers render.
  const allow = page.getByRole("button", { name: /Allow|سماح/ });
  if (await allow.count()) {
    await allow.first().click();
    await expect(page.getByRole("button", { name: /Update location|تحديث الموقع/ })).toBeVisible({ timeout: 15000 }).catch(() => {});
  }
  // Wait for markers (live marker + centers) to appear.
  await expect.poll(() => page.locator(".leaflet-marker-icon").count(), { timeout: 15000 }).toBeGreaterThan(0);

  const markerCount = await page.locator(".leaflet-marker-icon").count();

  // Zoom in so the center marker is large/clickable and separate from the live dot.
  const mapBox = await map.boundingBox();
  if (mapBox) {
    await page.mouse.move(mapBox.x + mapBox.width / 2, mapBox.y + mapBox.height / 2);
    await page.mouse.wheel(0, -700);
    await page.waitForTimeout(1800);
  }

  // Open center popups until we find a "Route to ..." button.
  const candidate = page.locator(".leaflet-popup button, .leaflet-popup a").filter({ hasText: /Route|مسار/ });
  // Wait for the map to re-center on the geolocation and the center marker to
  // be on-screen (it was off-screen when clicked early).
  try {
    await expect.poll(async () => {
      const b = await page.locator(".synly-center-marker").first().boundingBox();
      if (!b) return false;
      const m = await page.locator(".leaflet-container").boundingBox();
      if (!m) return false;
      return b.x >= m.x && b.y >= m.y && b.x + b.width <= m.x + m.width && b.y + b.height <= m.y + m.height;
    }, { timeout: 20000 }).toBe(true);
  } catch { /* proceed anyway */ }
  // The center marker is distinct from the live dot (0.25 km away), so clicking
  // it opens the CENTER popup (with the "Route to ..." button).
  await page.locator(".synly-center-marker").first().click({ timeout: 3000 });
  await expect(page.locator(".leaflet-popup").first()).toBeVisible({ timeout: 10000 });
  await expect(candidate.first()).toBeVisible({ timeout: 10000 });
  const routeButton = candidate;

  await routeButton.first().click();
  // The route badge should appear with the mocked distance/ETA and a solid route.
  const badgeFit = page.getByRole("button", { name: /Fit route|مطابقة المسار/ });
  await expect(badgeFit.first()).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(/3\.0\s*km/i).first()).toBeVisible({ timeout: 10000 });

  // The map uses preferCanvas, so the route polyline is canvas-rendered (not an
  // SVG path); the route is confirmed via the badge distance + clear below.

  // Clear should dismiss the badge.
  await page.getByRole("button", { name: /Clear|إلغاء/ }).first().click();
  await expect(badgeFit).toHaveCount(0, { timeout: 10000 });

  expect(errors, `runtime errors: ${errors.join(" | ")}`).toHaveLength(0);
  await context.close();
});