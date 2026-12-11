import { mapTileAttribution, mapTileUrl } from "./map-config";

export type MapTheme = "light" | "dark";

/**
 * Keyless OpenStreetMap raster tiles for BOTH light and dark themes: no API key
 * and no CARTO watermark. Theme styling (subtle desaturation/contrast in light,
 * inverted dark-mode in dark) is applied via CSS on the tile pane only, so
 * markers, popups, routes and floating controls are never filtered.
 * A custom non-OSM VITE_MAP_TILE_URL wins when a deployment provides one.
 */
export function getThemeTiles(): { url: string; attribution: string } {
  const configuredUrl = import.meta.env.VITE_MAP_TILE_URL;
  // The public OSM endpoint is the default/fallback. Keep a custom non-OSM
  // provider for deployments that supply one (it is not theme-styled here).
  const isPublicOsm = Boolean(configuredUrl?.includes("tile.openstreetmap.org"));

  if (configuredUrl && !isPublicOsm) {
    return { url: mapTileUrl, attribution: mapTileAttribution };
  }

  // Keyless OSM for every theme (light and dark).
  return { url: fallbackTileUrl, attribution: fallbackTileAttribution };
}

export const fallbackTileUrl = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const fallbackTileAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';