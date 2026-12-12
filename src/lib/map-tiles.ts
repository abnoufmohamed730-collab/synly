/**
 * Map style configuration for Synly.
 *
 * Synly uses MapLibre GL JS with keyless CARTO vector styles:
 *  - light: CARTO Positron (clean light-gray streets, matching the light rider reference)
 *  - dark:  CARTO Dark Matter (deep charcoal streets, matching the dark provider reference)
 *
 * These are vector styles served as JSON, not raster tiles. There are no per-tile
 * <img> elements and no CSS filters, so the hardware-compositing checkerboard
 * failure mode cannot occur.
 */
export type MapTheme = "light" | "dark";

export const MAP_STYLE_LIGHT_URL =
  "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
export const MAP_STYLE_DARK_URL =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

export const CARTO_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';

export function getMapStyleUrl(theme: MapTheme): string {
  return theme === "dark" ? MAP_STYLE_DARK_URL : MAP_STYLE_LIGHT_URL;
}

/**
 * Backwards-compatible alias used by older call sites/tests.
 */
export const mapStyleUrl = getMapStyleUrl;
