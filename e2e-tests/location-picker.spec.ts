import { expect, test } from "@playwright/test";

const VENDOR_ROLE = /Vendor|مزود/i;
const NEXT = /Next|Continue|التالي|متابعة/i;

test.describe("location picker (register flow)", () => {
  test("fixed center pin, zoom 16 autofocus, address readout, lift/drop and page scroll", async ({ page }) => {
    await page.addInitScript(() => {
      type Position = {
        coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null };
      };

      const position = {
        coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null },
      } satisfies Position;

      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition: (success: (pos: Position) => void) => success(position),
          watchPosition: (success: (pos: Position) => void) => {
            success(position);
            return 1;
          },
          clearWatch: () => {},
        },
      });

      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: {
          query: (query: { name: string }) =>
            query.name === "geolocation"
              ? Promise.resolve({ state: "granted", onchange: null })
              : Promise.reject(new Error("Unsupported permission")),
        },
      });
    });

    // Keep the test offline and deterministic; the picker falls back to
    // coordinates if this route is ever missed.
    await page.route("**/reverse**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ address: { road: "Test Street", suburb: "Test City" } }),
      }),
    );

    await page.goto("/register");

    await page.getByRole("button", { name: VENDOR_ROLE }).click();
    await page.getByRole("button", { name: NEXT }).click();
    await expect(page.getByLabel(/Username|اسم المستخدم/)).toBeVisible();
    await page.getByLabel(/Username|اسم المستخدم/i).fill("picker-test");
    await page.getByLabel(/Phone|الهاتف/i).fill("+201001234567");
    await page.getByLabel(/Email|البريد الإلكتروني/i).fill("picker-test@example.com");
    await page.getByLabel(/Password|كلمة المرور/i).fill("Password123!");
    await page.getByRole("button", { name: NEXT }).click();

    await expect(page.getByLabel(/Business \/ Center Name|Business name|اسم النشاط/i)).toBeVisible();
    await page.getByLabel(/Business \/ Center Name|Business name|اسم النشاط/i).fill("Test Shop");
    await page.getByRole("combobox").click();
    await page.getByRole("option", { name: /Mechanical Repair|إصلاح ميكانيكي/i }).click();
    await page.getByLabel(/Active Phone Numbers|Phone numbers|أرقام الهاتف/i).fill("+201001234568");
    await page.getByLabel(/Emergency line|خط الطوارئ/i).fill("+201001234569");
    await page.getByLabel(/Working hours|ساعات العمل/i).fill("09:00-18:00");
    await page.getByRole("checkbox").first().check();

    const picker = page.getByTestId("location-picker");
    await expect(picker).toBeVisible({ timeout: 15000 });

    const map = picker.locator(".leaflet-container");
    const pin = picker.getByTestId("location-picker-pin");

    // Autofill flies to LOCATION_ZOOM (16) and keeps the pin at the viewport center.
    await expect.poll(() => map.evaluate((el) => Number(el.dataset.zoom)), { timeout: 15000 }).toBe(16);

    const sameCenter = async () => {
      const mapBox = await map.boundingBox();
      const pinBox = await pin.boundingBox();
      if (!mapBox || !pinBox) return false;
      return (
        Math.abs(mapBox.x + mapBox.width / 2 - (pinBox.x + pinBox.width / 2)) <= 1 &&
        Math.abs(mapBox.y + mapBox.height / 2 - (pinBox.y + pinBox.height / 2)) <= 1
      );
    };

    await expect.poll(sameCenter, { timeout: 15000 }).toBe(true);

    // Address readout resolves (or falls back to coordinates) and the selected
    // coordinates are displayed next to it.
    await expect(picker.getByTestId("location-picker-address")).not.toHaveText("Getting address…", {
      timeout: 15000,
    });
    await expect(picker.getByTestId("location-picker-coordinates")).toContainText("30.04440, 31.23570");

    // Explicit "use my location" keeps zoom 16 and re-centers.
    await picker.getByTestId("location-picker-use-my-location").click();
    await expect.poll(() => map.evaluate((el) => Number(el.dataset.zoom)), { timeout: 15000 }).toBe(16);

    // Drag: the pin lifts during the drag, then settles back without leaving center.
    const box = await map.boundingBox();
    expect(box).not.toBeNull();
    const cx = box!.x + box!.width / 2;
    const cy = box!.y + box!.height / 2;

    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 240, cy + 140, { steps: 10 });
    await expect(pin).toHaveClass(/-translate-y-3/, { timeout: 3000 });
    await page.mouse.up();
    await expect(pin).not.toHaveClass(/-translate-y-3/, { timeout: 5000 });
    await expect(pin).not.toHaveClass(/-translate-y-1/, { timeout: 5000 });
    await expect.poll(sameCenter, { timeout: 15000 }).toBe(true);

    // Wheel over the map must not zoom it, and the page itself must remain
    // scrollable (no scroll-wheel hijacking).
    const zoomBefore = await map.evaluate((el) => Number(el.dataset.zoom));
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => map.evaluate((el) => Number(el.dataset.zoom)), { timeout: 3000 }).toBe(zoomBefore);
    await expect.poll(() => page.evaluate(() => window.scrollY), { timeout: 3000 }).toBeGreaterThan(scrollBefore);
  });
});