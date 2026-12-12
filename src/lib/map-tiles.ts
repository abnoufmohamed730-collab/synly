import { mapTileAttribution, mapTileUrl } from "./map-config";

export type MapTheme = "light" | "dark";

export interface MapTileLayer {
  url: string;
  attribution: string;
  /** "osm" uses {s} subdomains; "esri"/"custom" use a direct URL (Esri order {z}/{y}/{x}) */
  kind: "osm" | "esri" | "custom";
}

const OSM_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

// Esri World Dark Gray Canvas (keyless raster, no API key): base + labels/reference
// overlay. NOTE: Esri tile servers use {z}/{y}/{x} (row/col order), not Leaflet's
// {z}/{x}/{y}. These render as REAL dark raster tiles — no CSS filter on the pane.
const ESRI_DARK_BASE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const ESRI_DARK_REFERENCE =
  "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}";
const ESRI_ATTRIBUTION =
  "Esri, HERE, Garmin, &copy; <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a> contributors";

/**
 * Tile layers for the active theme. Dark = real keyless Esri Dark Gray raster
 * (base + labels) with per-tile OSM fallback on errors; Light = clean OSM.
 * A custom VITE_MAP_TILE_URL provider wins when supplied (single layer).
 */
export function getThemeLayers(theme: MapTheme): MapTileLayer[] {
  const configuredUrl = import.meta.env.VITE_MAP_TILE_URL;
  const isPublicOsm = Boolean(configuredUrl?.includes("tile.openstreetmap.org"));
  if (configuredUrl && !isPublicOsm) {
    return [{ url: mapTileUrl, attribution: mapTileAttribution, kind: "custom" }];
  }
  if (theme === "dark") {
    return [
      { url: ESRI_DARK_BASE, attribution: ESRI_ATTRIBUTION, kind: "esri" },
      { url: ESRI_DARK_REFERENCE, attribution: ESRI_ATTRIBUTION, kind: "esri" },
    ];
  }
  return [{ url: OSM_URL, attribution: OSM_ATTRIBUTION, kind: "osm" }];
}

export const fallbackTileUrl = OSM_URL;
export const fallbackTileAttribution = OSM_ATTRIBUTION;