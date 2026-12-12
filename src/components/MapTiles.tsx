import { useEffect, useRef, useState } from "react";
import { TileLayer, useMap } from "react-leaflet";
import type { TileErrorEvent } from "leaflet";
import { useTheme } from "next-themes";
import {
  getThemeLayers,
  DARK_ESRI_MAX_NATIVE_ZOOM,
  type MapTileLayer,
} from "../lib/map-tiles";

/**
 * Per-tile recovery budget. An OSM tile is retried on a different subdomain; a
 * non-OSM (Esri/custom) tile is swapped to the equivalent OSM tile so a failed or
 * slow tile never stays black. NOTE: the checkerboard black squares were caused by
 * a CSS filter on the tile pane (removed in index.css), NOT by tile loading — these
 * options/retry are for genuine slow/failed tiles and do not affect zoom/flyTo logic.
 *
 * Theme layering (option A):
 *  - OSM base is ALWAYS present (reliable keyless tiles, all zooms, maxNativeZoom 19).
 *  - Dark: Esri Dark Gray Base+Reference overlay is rendered ONLY at zoom <=
 *    DARK_ESRI_MAX_NATIVE_ZOOM (15). Above 15 the Esri layers are unmounted and OSM
 *    shows — guaranteeing no "Map data not yet available" placeholder at the zoom-16
 *    auto-focus. (Esri returns an HTTP-200 placeholder image that tileerror cannot
 *    catch, so it must be confined to the low-zoom window rather than relying on
 *    error fallback.)
 */
const MAX_TILE_RETRIES = 3;
const OSM_TILE_FALLBACK = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";

export function MapTiles() {
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? "dark" : "light";
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());

  useEffect(() => {
    const update = () => setZoom(map.getZoom());
    update();
    // zoomend only (not per-frame 'zoom') so Esri layers mount/unmount once per
    // settled zoom, avoiding re-mount churn during flyTo/zoom animations.
    map.on("zoomend", update);
    return () => {
      map.off("zoomend", update);
    };
  }, [map]);

  // Esri dark gray only within maxNativeZoom (z<=15); above it OSM shows (reliable).
  const esriEnabled = theme === "dark" && zoom <= DARK_ESRI_MAX_NATIVE_ZOOM;
  const layers = getThemeLayers(theme, { esriEnabled });

  const retryCountsRef = useRef<WeakMap<HTMLImageElement, number> | null>(null);
  if (retryCountsRef.current === null) {
    retryCountsRef.current = new WeakMap<HTMLImageElement, number>();
  }
  const retryCounts = retryCountsRef.current;

  const handleTileError = (e: TileErrorEvent) => {
    const attempts = (retryCounts.get(e.tile) ?? 0) + 1;
    if (attempts > MAX_TILE_RETRIES) return;
    retryCounts.set(e.tile, attempts);
    const { z, x, y } = e.coords;
    if (e.tile.src.includes("tile.openstreetmap.org")) {
      // OSM tile -> retry on a different subdomain (same z/x/y).
      const failed = /:\/\/([a-z])\.tile\.openstreetmap\.org\//.exec(e.tile.src)?.[1] ?? "a";
      const sub = "abcd"[("abcd".indexOf(failed) + attempts) % 4];
      e.tile.src = `https://${sub}.tile.openstreetmap.org/${z}/${x}/${y}.png`;
    } else {
      // Esri/custom tile -> fall back to the equivalent OSM tile (same z/x/y).
      e.tile.src = OSM_TILE_FALLBACK.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
    }
  };

  return (
    <>
      {layers.map((layer: MapTileLayer) => (
        <TileLayer
          key={layer.url}
          url={layer.url}
          attribution={layer.attribution}
          {...(layer.subdomains ? { subdomains: layer.subdomains } : {})}
          {...(layer.maxNativeZoom ? { maxNativeZoom: layer.maxNativeZoom } : {})}
          detectRetina
          // Keep a generous ring of tiles around the viewport so panning doesn't
          // unload/reload tiles (fewer blank flashes). Does not affect zoom/flyTo logic.
          keepBuffer={4}
          // Do NOT reload the tile grid at every integer zoom during zoom animations
          // (flyTo / auto-focus to 16). Tiles update when the zoom ends, keeping the
          // animation smooth and preventing mid-zoom blank tiles.
          updateWhenZooming={false}
          eventHandlers={{ tileerror: handleTileError }}
        />
      ))}
    </>
  );
}