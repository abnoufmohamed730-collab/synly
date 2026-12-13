import { test } from "@playwright/test";

const targets = {
  current: "http://127.0.0.1:4176/probe.html",
  worker: "http://127.0.0.1:4176/probe-worker.html",
};

test.describe("MapLibre production CSP probe", () => {
  for (const [name, url] of Object.entries(targets)) {
    test(`probe ${name}`, async ({ page }) => {
      const logs: string[] = [];
      page.on("console", (msg) => {
        if (msg.type() === "error" || msg.text().includes("MAP_EVENT")) logs.push(`console ${msg.type()}: ${msg.text()}`);
      });
      page.on("pageerror", (err) => logs.push(`pageerror: ${err.message}`));
      page.on("requestfailed", (req) => {
        if (req.url().includes("cartocdn")) logs.push(`requestfailed ${req.url()} :: ${req.failure()?.errorText}`);
      });
      page.on("response", (res) => {
        if (res.url().includes("cartocdn")) logs.push(`response ${res.status()} ${res.url()}`);
      });

      await page.goto(url, { waitUntil: "load" });
      await page.waitForTimeout(25000);

      const info = await page.evaluate(() => {
        const win = window as unknown as {
          __mapLog?: Array<{ event: string; extra?: unknown; t: number }>;
          __renderCount?: number;
        };
        const canvas = document.querySelector(".maplibregl-canvas") as HTMLCanvasElement | null;
        const mapEl = document.querySelector("[data-testid='maplibre-map']") as HTMLElement | null;
        const map = (window as unknown as { __map?: {
          isStyleLoaded(): boolean;
          loaded(): boolean;
          areTilesLoaded(): boolean;
          getZoom(): number;
          getStyle(): { layers?: unknown[]; sources?: Record<string, unknown> } | undefined;
        } }).__map;
        const canvasRect = canvas?.getBoundingClientRect();
        return {
          mapLog: win.__mapLog ?? [],
          renderCount: win.__renderCount ?? 0,
          mapStyle: mapEl?.dataset.mapStyle ?? "",
          mapZoom: mapEl?.dataset.zoom ?? "",
          mapState: map
            ? {
                styleLoaded: map.isStyleLoaded(),
                loaded: map.loaded(),
                tilesLoaded: map.areTilesLoaded(),
                zoom: map.getZoom(),
                layerCount: map.getStyle()?.layers?.length ?? 0,
                sourceCount: Object.keys(map.getStyle()?.sources ?? {}).length,
              }
            : null,
          canvas: canvas
            ? {
                width: canvas.width,
                height: canvas.height,
                rect: canvasRect ? { width: canvasRect.width, height: canvasRect.height } : null,
                background: getComputedStyle(canvas).backgroundColor,
                filter: getComputedStyle(canvas).filter,
                mixBlendMode: getComputedStyle(canvas).mixBlendMode,
              }
            : null,
          leafletTiles: document.querySelectorAll(".leaflet-tile").length,
          bodyText: document.body.innerText.slice(0, 300),
        };
      });

      console.log(`PROBE_${name} ` + JSON.stringify(info, null, 2));
      console.log(`LOGS_${name} ` + logs.join("\n"));
      await page.screenshot({ path: `probe-${name}.png`, fullPage: false });
    });
  }
});
