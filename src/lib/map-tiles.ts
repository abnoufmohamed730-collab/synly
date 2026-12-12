import { mapTileAttribution, mapTileUrl } from "./map-config";

export type MapTheme = "light" | "dark";

export interface MapTileLayer {
  url: string;
  attribution: string;
  /** "osm" uses {s} subdomains; "esri"/"custom" use a direct URL (Esri order {z}/{y}/{x}) */
  kind: "osm" | "esri" | "custom";
  /** Source zoom cap; callers gate the layer to this zoom (above it OSM shows). */
  maxNativeZoom?: number;
  subdomains?: string;
}

const SUBDOMAINS = "abcd";
const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// Esri World Dark Gray Canvas (keyless raster, no API key). NOTE: Esri tile servers
// use {z}/{y}/{x} (row/col), not Leaflet's {z}/{x}/{y}. IMPORTANT: these can return
// an HTTP-200 PLACEHOLDER image ("Map data not yet available") instead of a map tile,
// which Leaflet's tileerror cannot catch — so they are only used within
// DARK_ESRI_MAX_NATIVE_ZOOM, with OSM as the guaranteed base/fallback at every zoom
// (and above the cap). They render as REAL dark raster — no CSS filter on the pane.
const ESRI_DARK_BASE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const ESRI_DARK_REFERENCE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const ESRI_ATTRIBUTION =
  "Esri, HERE, Garmin, &copy; <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a> contributors";

/** Esri dark gray is only used at/below this zoom; above it OSM shows (reliable, no placeholder). */
export const DARK_ESRI_MAX_NATIVE_ZOOM = 15;

/**
 * Tile layers for the active theme.
 * - OSM base is ALWAYS rendered (reliable keyless tiles, maxNativeZoom 19, all zooms,
 *   subdomain rotation) — it never shows "Map data not yet available".
 * - Dark: Esri Dark Gray Base+Reference overlay ONLY within maxNativeZoom (z<=15);
 *   above 15 the Esri layers are not rendered and OSM shows (reliable, no placeholder
 *   at the zoom-16 auto-focus). Below 15 Esri gives the dark gray look.
 * A custom VITE_MAP_TILE_URL provider wins when supplied (single layer).
 */
export function getThemeLayers(
  theme: MapTheme,
  opts: { esriEnabled?: boolean } = {},
): MapTileLayer[] {
  const configuredUrl = import.meta.env.VITE_MAP_TILE_URL;
  const isPublicOsm = Boolean(configuredUrl?.includes("tile.openstreetmap.org"));
  if (configuredUrl && !isPublicOsm) {
    return [{ url: mapTileUrl, attribution: mapTileAttribution, kind: "custom" }];
  }

  // Guaranteed base/fallback at ALL zoom levels (never the Esri placeholder).
  const layers: MapTileLayer[] = [
    { url: OSM_URL, attribution: OSM_ATTRIBUTION, kind: "osm", maxNativeZoom: 19, subdomains: SUBDOMAINS },
  ];

  // Dark: Esri Dark Gray overlay ONLY within maxNativeZoom (z<=15).
  if (theme === "dark" && opts.esriEnabled !== false) {
    layers.push(
      { url: ESRI_DARK_BASE, attribution: ESRI_ATTRIBUTION, kind: "esri", maxNativeZoom: DARK_ESRI_MAX_NATIVE_ZOOM },
      { url: ESRI_DARK_REFERENCE, attribution: ESRI_ATTRIBUTION, kind: "esri", maxNativeZoom: DARK_ESRI_MAX_NATIVE_ZOOM },
    );
  }

  return layers;
}

export const fallbackTileUrl = OSM_URL;
export const fallbackTileAttribution = OSM_ATTRIBUTION;