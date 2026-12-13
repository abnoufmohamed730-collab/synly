import { chromium } from "@playwright/test";

const url = process.argv[2] || "http://127.0.0.1:8080/debug-worker.html?worker=default";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
const events = [];
page.on("request", (req) => {
  if (req.url().includes("cartocdn") || req.url().includes(".mvt") || req.url().includes(".pbf")) {
    events.push({ kind: "request", url: req.url().slice(0, 220) });
  }
});
page.on("response", (res) => {
  if (res.url().includes("cartocdn") || res.url().includes(".mvt") || res.url().includes(".pbf")) {
    events.push({ kind: "response", status: res.status(), url: res.url().slice(0, 220) });
  }
});
page.on("requestfailed", (req) => {
  if (req.url().includes("cartocdn") || req.url().includes(".mvt") || req.url().includes(".pbf")) {
    events.push({ kind: "failed", url: req.url().slice(0, 220), error: req.failure()?.errorText });
  }
});
page.on("console", (msg) => {
  if (msg.type() === "error" || msg.text().includes("worker") || msg.text().includes("Worker")) {
    events.push({ kind: "console", type: msg.type(), text: msg.text().slice(0, 400) });
  }
});
page.on("pageerror", (err) => events.push({ kind: "pageerror", text: err.message.slice(0, 400) }));

await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(20000);
const info = await page.evaluate(() => {
  const m = window.__map;
  if (!m) return { hasMap: false };
  const c = m.getCanvas();
  const cv = document.createElement("canvas");
  cv.width = c.width; cv.height = c.height;
  const ctx = cv.getContext("2d");
  let pixels = null;
  try {
    ctx.drawImage(c, 0, 0);
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const colors = new Set();
    for (let i = 0; i < d.length; i += 4 * 41) colors.add(`${d[i]},${d[i + 1]},${d[i + 2]}`);
    pixels = { distinct: colors.size, sample: [...colors].slice(0, 8) };
  } catch (e) { pixels = String(e); }
  return {
    hasMap: true,
    workerUrl: m?.getWorkerUrl?.() ?? null,
    center: m.getCenter(),
    zoom: m.getZoom(),
    canvas: { w: c.width, h: c.height, rect: c.getBoundingClientRect().toJSON() },
    styleLoaded: m.isStyleLoaded(),
    loaded: m.loaded(),
    tilesLoaded: m.areTilesLoaded(),
    layers: m.getStyle()?.layers?.length,
    sources: m.getStyle() ? Object.keys(m.getStyle().sources) : [],
    features: {
      roads: m.queryRenderedFeatures({ layers: ["road_minor_case"] }).length,
      places: m.queryRenderedFeatures({ layers: ["place_city_r6"] }).length,
      water: m.queryRenderedFeatures({ layers: ["water"] }).length,
    },
    pixels,
    errors: window.__errors ?? null,
  };
});
console.log("EVENTS", JSON.stringify(events, null, 1));
console.log("INFO", JSON.stringify(info, null, 1));
await browser.close();