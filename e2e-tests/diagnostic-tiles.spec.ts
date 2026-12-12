import { test, expect } from "@playwright/test";
import { inflateSync } from "node:zlib";

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

// Minimal PNG decoder (8-bit, non-interlaced, RGB/RGBA) -> RGBA buffer.
function decodePng(buffer: Buffer): { width: number; height: number; data: Buffer; channels: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buffer[i] !== sig[i]) return null;
  let offset = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat: Buffer[] = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      bitDepth = data[8]; colorType = data[9]; interlace = data[12];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    offset += 12 + length;
  }
  if (bitDepth !== 8 || interlace !== 0) return null;
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (channels === 0) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const row = raw.subarray(pos, pos + stride); pos += stride;
    const outRow = out.subarray(y * stride, y * stride + stride);
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? outRow[x - channels] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? out[(y - 1) * stride + x - channels] : 0;
      let val = row[x];
      switch (filter) {
        case 0: break;
        case 1: val = (val + left) & 0xff; break;
        case 2: val = (val + up) & 0xff; break;
        case 3: val = (val + ((left + up) >> 1)) & 0xff; break;
        case 4: {
          const p = left + up - upLeft;
          const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
          const pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
          val = (val + pred) & 0xff; break;
        }
        default: return null;
      }
      outRow[x] = val;
    }
  }
  return { width, height, data: out, channels };
}

function nearBlackPng(buffer: Buffer, threshold = 32): number {
  const img = decodePng(buffer);
  if (!img) return -1;
  let count = 0;
  for (let i = 0; i < img.data.length; i += img.channels) {
    if (img.data[i] < threshold && img.data[i + 1] < threshold && img.data[i + 2] < threshold) count++;
  }
  return count;
}

test.describe("tile black-square diagnostic (report-only)", () => {
  test("diagnose checkerboard black tiles / filter A/B / tile failures", async ({ browser }) => {
    test.setTimeout(90000);
    test.skip(!process.env.DIAG_TILES, "tile diagnostic (opt-in: DIAG_TILES=1)");
    test.skip(!email || !password, "Requires isolated test credentials");

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => {
      type Position = { coords: { latitude: number; longitude: number; accuracy: number; heading: number | null; speed: number | null } };
      const position = { coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 20, heading: null, speed: null } };
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: {
          getCurrentPosition: (success: (p: Position) => void) => success(position),
          watchPosition: (success: (p: Position) => void) => { success(position); return 1; },
          clearWatch: () => {},
        },
      });
      Object.defineProperty(navigator, "permissions", {
        configurable: true,
        value: {
          query: (query: { name: string }) => {
            if (query.name !== "geolocation") return Promise.reject(new Error("Unsupported permission"));
            return Promise.resolve({ state: "granted", onchange: null });
          },
        },
      });
    });

    const page = await context.newPage();
    const tileFailures: string[] = [];
    const tileBadStatuses: string[] = [];
    page.on("requestfailed", (req) => {
      if (req.url().includes("tile.openstreetmap.org")) tileFailures.push(`${req.failure()?.errorText} ${req.url()}`);
    });
    page.on("response", (res) => {
      if (res.url().includes("tile.openstreetmap.org") && res.status() >= 400) tileBadStatuses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto("/login");
    await page.getByLabel("Email").fill(email!);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL(/\/user$/, { timeout: 30000 });

    const map = page.locator(".leaflet-container");
    const allow = page.getByRole("button", { name: /Allow|سماح/ });
    if (await allow.count()) {
      await allow.click();
      await expect(map).toHaveAttribute("data-zoom", "16", { timeout: 30000 });
    }
    // let tiles settle
    await page.waitForTimeout(6000);

    // hide floating overlays so screenshots are tile-only
    await page.addStyleTag({ content: `.leaflet-control-container, [class*="backdrop-blur"] { display: none !important; }` });

    const tileStats = () =>
      page.evaluate(() => {
        const tiles = Array.from(document.querySelectorAll(".leaflet-tile")) as HTMLImageElement[];
        const unloaded = tiles.filter((t) => !t.complete || t.naturalWidth === 0);
        const loaded = tiles.filter((t) => t.complete && t.naturalWidth > 0);
        const bbox = tiles[0]?.getBoundingClientRect();
        return {
          total: tiles.length,
          loaded: loaded.length,
          unloaded: unloaded.length,
          unloadedSample: unloaded.slice(0, 5).map((t) => {
            const r = t.getBoundingClientRect();
            return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
          }),
          mapBox: bbox ? { x: Math.round(bbox.x), y: Math.round(bbox.y), w: Math.round(bbox.width), h: Math.round(bbox.height) } : null,
        };
      });

    // Wait for tiles to settle (Esri raster can be slower than OSM) up to ~20s.
    const settle = async (timeoutMs = 20000) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        const s = await tileStats();
        if (s.unloaded === 0) return s;
        await page.waitForTimeout(500);
      }
      return await tileStats();
    };
    const before = await settle();
    const shotOn = await map.screenshot();
    const blackOn = nearBlackPng(shotOn);

    // Toggle the tile-pane filter OFF (same tiles, no reload) -> isolates filter visual effect.
    await page.addStyleTag({ content: `.leaflet-container .leaflet-tile-pane { filter: none !important; }` });
    await page.waitForTimeout(1500);
    const after = await tileStats();
    const shotOff = await map.screenshot();
    const blackOff = nearBlackPng(shotOff);

    // Force a full tile reload with filter still OFF (fresh tile requests) -> tests hang/failure recovery.
    await page.evaluate(() => {
      // Nudge the view to force Leaflet to re-evaluate/refresh tiles, then back.
      type LeafletLike = {
        getCenter: () => { lat: number; lng: number };
        getZoom: () => number;
        setView: (c: { lat: number; lng: number }, z: number, o: { animate: boolean }) => void;
      };
      const el = document.querySelector(".leaflet-container") as
        | (HTMLElement & { __leaflet?: LeafletLike | null; _leaflet?: LeafletLike | null })
        | null;
      const map = el?.__leaflet ?? el?._leaflet;
      if (map && typeof map.setView === "function") {
        const c = map.getCenter();
        const z = map.getZoom();
        map.setView(c, z, { animate: false });
      }
    });
    await page.waitForTimeout(4000);
    const afterReload = await tileStats();
    const shotReload = await map.screenshot();
    const blackReload = nearBlackPng(shotReload);

    console.log("TILE_DIAGNOSTIC " + JSON.stringify({
      before: { total: before.total, loaded: before.loaded, unloaded: before.unloaded, unloadedSample: before.unloadedSample },
      afterFilterOff: { total: after.total, loaded: after.loaded, unloaded: after.unloaded },
      afterReload: { total: afterReload.total, loaded: afterReload.loaded, unloaded: afterReload.unloaded },
      blackPixels: { filterOn: blackOn, filterOff: blackOff, filterOffAfterReload: blackReload },
      tileRequestFailures: tileFailures.length,
      tileBadStatuses: tileBadStatuses.length,
      sampleFailures: tileFailures.slice(0, 5),
      sampleBadStatus: tileBadStatuses.slice(0, 5),
    }));

    // Regression guard: tiles fully loaded AND no CSS filter on the tile pane
    // (the checkerboard was caused by a pane filter). Dark Esri raster tiles are
    // legitimately dark, so the black-pixel count is informational, not a threshold.
    expect(before.unloaded).toBe(0);
    const paneFilter = await page.evaluate(() => {
      const p = document.querySelector(".leaflet-tile-pane") as Element | null;
      return p ? getComputedStyle(p).filter : "none";
    });
    expect(paneFilter).toBe("none");

    await context.close();
  });
});