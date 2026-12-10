import { mapTileAttribution, mapTileUrl } from "./map-config";

export type MapTheme = "light" | "dark";

const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

/**
 * CartoDB Positron (light) / Dark Matter (dark) are deliberately quiet,
 * low-contrast basemaps so markers, routes and UI tokens stay the focus.
 * A custom non-OSM VITE_MAP_TILE_URL wins when a deployment provides one.
 * The public OSM endpoint is treated as the old default and falls back to the
 * theme-aware Carto basemap below, which itself falls back to public OSM.
 */
export function getThemeTiles(theme: MapTheme): { url: string; attribution: string } {
  const configuredUrl = import.meta.env.VITE_MAP_TILE_URL;
  // The public OSM endpoint is the old development default, not a theme-aware
  // basemap. Treat it as the fallback and use Carto for the active theme; keep
  // non-OSM custom providers for deployments that supply them.
  const isPublicOsm = Boolean(configuredUrl?.includes("tile.openstreetmap.org"));

  if (configuredUrl && !isPublicOsm) {
    return { url: mapTileUrl, attribution: mapTileAttribution };
  }

  const variant = theme === "dark" ? "dark_all" : "light_all";
  return {
    url: `https://{s}.basemaps.cartocdn.com/${variant}/{z}/{x}/{y}{r}.png`,
    attribution: CARTO_ATTRIBUTION,
  };
}

export const fallbackTileUrl = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
export const fallbackTileAttribution =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';