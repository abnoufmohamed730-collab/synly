import { chromium } from "@playwright/test";

const url = process.argv[2] || "http://127.0.0.1:8080/debug-worker.html?worker=default";
const out = process.argv[3] || "map-render.png";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message.slice(0, 300)));
await page.goto(url, { waitUntil: "load" });
await page.waitForTimeout(25000);

const info = await page.evaluate(() => {
  const m = window.__map;
  const style = m.getStyle();
  const interesting = style.layers.filter(
    (l) => /road|place|water|building|landuse/i.test(l.id) && l.type !== "background",
  );
  const layerInfo = interesting.slice(0, 40).map((l) => ({
    id: l.id,
    type: l.type,
    sourceLayer: l["source-layer"] ?? null,
    minzoom: l.minzoom ?? 0,
    maxzoom: l.maxzoom ?? 24,
    visibility: l.layout?.visibility ?? "visible",
  }));
  const counts = {};
  for (const l of style.layers) {
    if (l.type === "background") continue;
    try {
      const n = m.queryRenderedFeatures({ layers: [l.id] }).length;
      if (n > 0) counts[l.id] = n;
    } catch { /* ignore nonexistent/invalid */ }
  }
  return {
    center: m.getCenter(),
    zoom: m.getZoom(),
    canvas: { w: m.getCanvas().width, h: m.getCanvas().height },
    styleLoaded: m.isStyleLoaded(),
    loaded: m.loaded(),
    tilesLoaded: m.areTilesLoaded(),
    layerCount: style.layers.length,
    layerInfo,
    layersWithFeatures: counts,
    totalFeaturesWithLayers: Object.values(counts).reduce((a, b) => a + b, 0),
  };
});

await page.screenshot({ path: out });
console.log(JSON.stringify(info, null, 1));
await browser.close();