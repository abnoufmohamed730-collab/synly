import { mapTileAttribution, mapTileUrl } from "./map-config";

export type MapTheme = "light" | "dark";

const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

/**
 * CartoDB Positron (light) / Dark Matter (dark) are deliberately quiet,
 * low-contrast basemaps so markers, routes and UI tokens stay the focus.
 * A custom VITE_MAP_TILE_URL still wins when a deployment provides one.
 */
export function getThemeTiles(theme: MapTheme): { url: string; attribution: string } {
  if (import.meta.env.VITE_MAP_TILE_URL) {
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