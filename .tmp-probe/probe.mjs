// Desktop layout + MapLibre coexistence probe (report-only).
import { chromium } from "@playwright/test";
import { inflateSync } from "node:zlib";
import fs from "node:fs";
import path from "node:path";

const OUT = process.env.PROBE_OUT || "C:/Users/Xhide01/AppData/Local/hermes/cache/scratch/probe-out";
fs.mkdirSync(OUT, { recursive: true });

// ---- minimal PNG decoder (8-bit non-interlaced RGB/RGBA) ----
function decodePng(buffer) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < 8; i++) if (buffer[i] !== sig[i]) return null;
  let offset = 8, width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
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

function analyzePng(buffer) {
  const img = decodePng(buffer);
  if (!img) return { decodeError: true };
  const { width, height, data, channels } = img;
  let black = 0, transparent = 0, sum = [0, 0, 0], sumSq = [0, 0, 0], n = 0;
  // sample every 2nd pixel for speed
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const i = (y * width + x) * channels;
      if (channels === 4 && data[i + 3] === 0) { transparent++; continue; }
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (r < 16 && g < 16 && b < 16) black++;
      sum[0] += r; sum[1] += g; sum[2] += b;
      sumSq[0] += r * r; sumSq[1] += g * g; sumSq[2] += b * b;
      n++;
    }
  }
  const mean = sum.map((v) => v / n);
  const std = sumSq.map((v, i) => Math.sqrt(Math.max(0, v / n - mean[i] * mean[i])));
  // checkerboard detector: count near-black pixels inside a 24px grid of 8px cells
  let blackCells = 0, totalCells = 0;
  for (let cy = 0; cy < height; cy += 24) {
    for (let cx = 0; cx < width; cx += 24) {
      totalCells++;
      let cellBlack = 0, cellN = 0;
      for (let y = cy; y < Math.min(cy + 24, height); y += 3) {
        for (let x = cx; x < Math.min(cx + 24, width); x += 3) {
          const i = (y * width + x) * channels;
          if (data[i] < 24 && data[i + 1] < 24 && data[i + 2] < 24) cellBlack++;
          cellN++;
        }
      }
      if (cellN && cellBlack / cellN > 0.85) blackCells++;
    }
  }
  return {
    width, height,
    blackFraction: +(black / n).toFixed(4),
    transparentFraction: +(transparent / n).toFixed(4),
    mean: mean.map((v) => +v.toFixed(1)),
    std: std.map((v) => +v.toFixed(1)),
    checkerboardCells: blackCells,
    checkerboardTotal: totalCells,
  };
}

const email = process.env.DYAD_TEST_USER_EMAIL;
const password = process.env.DYAD_TEST_USER_PASSWORD;

const configs = [];
for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }]) {
  for (const theme of ["light", "dark"]) configs.push({ viewport, theme });
}

const BASE = process.env.BASE_URL || "http://127.0.0.1:4174";
const browser = await chromium.launch({ headless: true });
const results = [];

for (const cfg of configs) {
  const tag = `${cfg.viewport.width}x${cfg.viewport.height}-${cfg.theme}`;
  const context = await browser.newContext({
    viewport: cfg.viewport,
    deviceScaleFactor: 1,
    locale: "en-US",
  });
  await context.addInitScript(({ theme }) => {
    localStorage.setItem("theme", theme);
    document.documentElement.classList.toggle("dark", theme === "dark");
    const position = {
      coords: {
        latitude: 30.0444, longitude: 31.2357, accuracy: 20,
        heading: null, speed: null,
      },
    };
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: (success) => success(position),
        watchPosition: (success) => { success(position); return 1; },
        clearWatch: () => {},
      },
    });
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: {
        query: (q) => q.name === "geolocation"
          ? Promise.resolve({ state: "granted", onchange: null })
          : Promise.reject(new Error("unsupported")),
      },
    });
  }, { theme: cfg.theme });

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL(/\/user$/, { timeout: 30000 });

  const map = page.locator("[data-testid='maplibre-map']");
  await map.waitFor({ state: "visible", timeout: 30000 });
  await page.waitForFunction(
    () => {
      const el = document.querySelector("[data-testid='maplibre-map']");
      return el && el.dataset.mapStyle && el.dataset.mapStyle.includes("style.json");
    },
    { timeout: 30000 },
  ).catch(() => {});
  await page.waitForTimeout(4000);

  const metrics = await page.evaluate(() => {
    const mapEl = document.querySelector("[data-testid='maplibre-map']");
    if (!mapEl) return { error: "no map element" };
    const canvas = mapEl.querySelector(".maplibregl-canvas");
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    };
    const cs = (el) => {
      if (!el) return null;
      const s = getComputedStyle(el);
      return {
        position: s.position, width: s.width, height: s.height, minWidth: s.minWidth, minHeight: s.minHeight,
        display: s.display, overflow: s.overflow, filter: s.filter, mixBlendMode: s.mixBlendMode,
        pointerEvents: s.pointerEvents, opacity: s.opacity, transform: s.transform,
      };
    };
    // ancestor chain to find 0-size or overflow clipping
    const chain = [];
    let el = mapEl.parentElement;
    while (el && chain.length < 8) {
      chain.push({ tag: el.tagName, cls: el.className?.toString().slice(0, 160), ...rect(el), ...cs(el) });
      el = el.parentElement;
    }
    const zoomButtons = Array.from(document.querySelectorAll("button[aria-label]"))
      .map((b) => ({ label: b.getAttribute("aria-label"), rect: rect(b), pointerEvents: cs(b)?.pointerEvents, disabled: b.disabled }))
      .filter((b) => /zoom|recenter|my location|live follow|update location|zoom in|zoom out/i.test(b.label || ""));
    const hit = (el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top ? top.tagName + "." + (top.className?.toString().slice(0, 80) || "") : "none";
    };
    const buttonHit = Array.from(document.querySelectorAll("button[aria-label]"))
      .filter((b) => /zoom in|zoom out|my location|live follow|update location/i.test(b.getAttribute("aria-label") || ""))
      .map((b) => ({ label: b.getAttribute("aria-label"), rect: rect(b), hit: hit(b), disabled: b.disabled }));
    const mapCenterHit = (() => {
      const r = mapEl.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top ? top.tagName + "." + (top.className?.toString().slice(0, 100) || "") : "none";
    })();
    // full-page overlays that are interactive
    const overlays = Array.from(document.querySelectorAll("div.absolute, div.fixed"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 50 && r.height > 50 && el.children.length > 0;
      })
      .slice(0, 40)
      .map((el) => ({ cls: el.className?.toString().slice(0, 140), ...rect(el) }));
    return {
      mapStyle: mapEl.dataset.mapStyle,
      theme: mapEl.dataset.theme,
      zoom: mapEl.dataset.zoom,
      mapRect: rect(mapEl),
      canvas: canvas ? { ...rect(canvas), cssW: canvas.clientWidth, cssH: canvas.clientHeight, bw: canvas.width, bh: canvas.height } : null,
      mapCs: cs(mapEl),
      canvasCs: cs(canvas),
      chain,
      zoomButtons,
      buttonHit,
      mapCenterHit,
      overlays,
      bodyScroll: { w: document.body.scrollWidth, h: document.body.scrollHeight, iw: document.documentElement.clientWidth, ih: document.documentElement.clientHeight },
    };
  });

  // screenshot map element for pixel analysis
  let pixels = null;
  try {
    const shot = await map.screenshot({ animations: "disabled" });
    fs.writeFileSync(path.join(OUT, `${tag}-map.png`), shot);
    pixels = analyzePng(shot);
  } catch (e) {
    pixels = { screenshotError: String(e) };
  }
  let fullShot = null;
  try {
    fullShot = await page.screenshot({ fullPage: false });
    fs.writeFileSync(path.join(OUT, `${tag}-full.png`), fullShot);
  } catch {}

  // interactions: zoom in via the visible zoom+ control, then drag map
  const interactions = {};
  try {
    const zoomIn = page.getByRole("button", { name: /zoom in/i }).first();
    if (await zoomIn.count()) {
      const before = await map.getAttribute("data-zoom");
      await zoomIn.click({ force: true });
      await page.waitForTimeout(600);
      const after = await map.getAttribute("data-zoom");
      interactions.zoomIn = { before, after, changed: before !== after };
    }
  } catch (e) { interactions.zoomIn = { error: String(e) }; }

  try {
    const r = (await map.boundingBox()) || { x: 0, y: 0, width: 0, height: 0 };
    const before = await page.screenshot();
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + 140, r.y + r.height / 2 + 60, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const after = await page.screenshot();
    let diff = 0;
    if (before.length && after.length) {
      // cheap byte-diff ratio (PNGs differ if content changed)
      diff = before === after ? 0 : 1;
    }
    interactions.drag = { movedPixelsChanged: diff === 1, beforeBytes: before.length, afterBytes: after.length };
  } catch (e) { interactions.drag = { error: String(e) }; }

  // hit test at map center after drag: should still be canvas
  try {
    interactions.mapCenterHitAfter = await page.evaluate(() => {
      const mapEl = document.querySelector("[data-testid='maplibre-map']");
      if (!mapEl) return "no-map";
      const r = mapEl.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return top ? top.tagName + "." + (top.className?.toString().slice(0, 100) || "") : "none";
    });
  } catch (e) { interactions.mapCenterHitAfter = String(e); }

  // collapse bottom sheet and verify map still interactive + handle visibility
  try {
    const handle = page.getByRole("button", { name: /collapse panel/i }).first();
    if (await handle.count()) {
      const beforeCard = await page.locator(".glass-sheet").last().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { bottom: Math.round(r.bottom), top: Math.round(r.top), h: Math.round(r.height) };
      });
      await handle.click();
      await page.waitForTimeout(700);
      const afterCard = await page.locator(".glass-sheet").last().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { bottom: Math.round(r.bottom), top: Math.round(r.top), h: Math.round(r.height) };
      });
      interactions.collapseSheet = { beforeCard, afterCard, handleStillVisible: await handle.isVisible().catch(() => false) };
    }
  } catch (e) { interactions.collapseSheet = { error: String(e) }; }

  // sidebar at desktop
  try {
    const menu = page.getByRole("button", { name: /open menu/i }).first();
    if (await menu.count()) {
      await menu.click();
      await page.waitForTimeout(600);
      const drawer = page.locator("aside, div.fixed.z-50").first();
      interactions.sidebarOpen = {
        drawerVisible: await page.locator("aside").first().isVisible().catch(() => false),
        bodyScrollW: await page.evaluate(() => document.body.scrollWidth),
      };
      // close via Escape / backdrop
      await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
    }
  } catch (e) { interactions.sidebarOpen = { error: String(e) }; }

  results.push({ tag, viewport: cfg.viewport, theme: cfg.theme, metrics, pixels, interactions, consoleErrors: consoleErrors.slice(0, 8), pageErrors: pageErrors.slice(0, 5) });
  await context.close();
}

await browser.close();
fs.writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
console.log("PROBE_DONE " + path.join(OUT, "results.json"));