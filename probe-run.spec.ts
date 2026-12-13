import { test } from "@playwright/test";

// Loads the real MapLibreMap under the production vercel.json CSP and reports:
//  - every cartocdn response status (style/sprite/glyphs/tiles)
//  - every cartocdn request failure
//  - console errors / CSP violations
//  - the map event log (styleimagemissing, error, render, tilesLoaded, styleLoaded)
test("probe MapLibre glyphs/sprite/tiles under production CSP", async ({ page }) => {
  test.setTimeout(60_000);
  const consoleMsgs: string[] = [];
  const cartoResponses: string[] = [];
  const cartoFailures: string[] = [];
  page.on("console", (m) => {
    const t = m.text();
    if (m.type() === "error" || t.includes("MAP_EVENT") || /Content Security Policy|Refused to/i.test(t)) {
      consoleMsgs.push(`console ${m.type()}: ${t}`);
    }
  });
  page.on("pageerror", (e) => consoleMsgs.push(`pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    if (r.url().includes("cartocdn")) cartoFailures.push(`${r.failure()?.errorText} :: ${r.url().slice(0, 200)}`);
  });
  page.on("response", (r) => {
    if (r.url().includes("cartocdn")) cartoResponses.push(`${r.status()} ${r.url().slice(0, 200)}`);
  });

  await page.goto("http://127.0.0.1:4180/probe-run.html", { waitUntil: "load" });
  // Let the map load tiles/sprites/glyphs and render.
  await page.waitForTimeout(20000);

  const info = await page.evaluate(() => {
    const w = window as unknown as { __mapLog?: unknown[]; __renderCount?: number };
    const canvas = document.querySelector(".maplibregl-canvas") as HTMLCanvasElement | null;
    const mapEl = document.querySelector("[data-testid='maplibre-map']") as HTMLElement | null;
    const events = (w.__mapLog ?? []) as Array<{ event: string; extra?: any }>;
    return {
      renderCount: w.__renderCount ?? 0,
      mapStyle: mapEl?.dataset.mapStyle ?? "",
      mapZoom: mapEl?.dataset.zoom ?? "",
      canvas: canvas
        ? {
            w: canvas.width,
            h: canvas.height,
            cssW: Math.round(canvas.getBoundingClientRect().width),
            cssH: Math.round(canvas.getBoundingClientRect().height),
          }
        : null,
      eventSummary: {
        loads: events.filter((e) => e.event === "load" || e.event === "style.load").length,
        renders: events.filter((e) => e.event === "render").length,
        styleImageMissing: events.filter((e) => e.event === "styleimagemissing").map((e) => e.extra),
        errors: events.filter((e) => e.event === "error").map((e) => e.extra),
        dataEvents: events.filter((e) => e.event === "data").length,
      },
      lastSnapshot: (() => {
        const renders = events.filter((e) => e.event === "render");
        return renders.length ? renders[renders.length - 1].extra : null;
      })(),
    };
  });

  console.log(
    "PROBE_RESULT " +
      JSON.stringify({ consoleMsgs, cartoResponses, cartoFailures, info }, null, 2),
  );
  await page.screenshot({ path: "probe-result.png" });
});