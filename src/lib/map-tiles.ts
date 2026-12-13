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

// CARTO vector tile source + glyphs + sprite shared by the primary styles and
// the inline fallback below (served from tiles.basemaps.cartocdn.com, which the
// CSP allows via connect-src/img-src/font-src).
export const CARTO_TILES_URL =
  "https://tiles.basemaps.cartocdn.com/v/20261118-01/vectortiles/carto.streets/v2/{z}/{x}/{y}.mvt";
export const CARTO_GLYPHS_URL =
  "https://tiles.basemaps.cartocdn.com/v/20261118-01/fonts/{fontstack}/{range}.pbf";
export const CARTO_SPRITE_URL =
  "https://tiles.basemaps.cartocdn.com/v/20261118-01/gl/positron-gl-style/sprite";

/**
 * Minimal inline fallback style (no style.json fetch) so labels + geometry keep
 * rendering if the primary positron/dark-matter style.json is unavailable. It
 * reuses the same CSP-allowed CARTO tiles/glyphs/sprite and a compact layer set
 * (background, water, landuse, roads, place/road/waterway labels). MapLibreMap
 * swaps to this if the primary style hasn't loaded within 10s.
 */
export const MAP_STYLE_FALLBACK = {
  version: 8,
  glyphs: CARTO_GLYPHS_URL,
  sprite: CARTO_SPRITE_URL,
  sources: {
    protomaps: {
      type: "vector",
      tiles: [CARTO_TILES_URL],
      minzoom: 0,
      maxzoom: 15,
    },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#fafaf8" } },
    { id: "water", type: "fill", source: "protomaps", "source-layer": "water", paint: { "fill-color": "#d4dadc" } },
    { id: "landuse", type: "fill", source: "protomaps", "source-layer": "landuse", minzoom: 6, paint: { "fill-color": "#efefec" } },
    { id: "roads", type: "line", source: "protomaps", "source-layer": "roads", minzoom: 8, paint: { "line-color": "#e8e8e8", "line-width": 1.2 } },
    {
      id: "place-labels",
      type: "symbol",
      source: "protomaps",
      "source-layer": "places",
      layout: {
        "text-field": ["coalesce", ["get", "name"], ["get", "name:en"]],
        "text-font": ["Open Sans Regular"],
        "text-size": { stops: [[10, 11], [14, 14]] },
        "text-max-width": 10,
      },
      paint: { "text-color": "#2b2b2b", "text-halo-color": "#fafaf8", "text-halo-width": 1 },
    },
    {
      id: "road-labels",
      type: "symbol",
      source: "protomaps",
      "source-layer": "roads",
      minzoom: 13,
      layout: {
        "text-field": ["coalesce", ["get", "name"], ["get", "name:en"]],
        "text-font": ["Open Sans Regular"],
        "text-size": 11,
        "symbol-placement": "line",
        "symbol-spacing": 240,
      },
      paint: { "text-color": "#6b6b6b", "text-halo-color": "#fafaf8", "text-halo-width": 1 },
    },
    {
      id: "waterway-labels",
      type: "symbol",
      source: "protomaps",
      "source-layer": "water",
      minzoom: 12,
      layout: {
        "text-field": ["coalesce", ["get", "name"], ["get", "name:en"]],
        "text-font": ["Open Sans Regular Italic", "Open Sans Regular"],
        "text-size": 11,
        "symbol-placement": "line",
      },
      paint: { "text-color": "#5a7d8a", "text-halo-color": "#fafaf8", "text-halo-width": 1 },
    },
  ],
};
