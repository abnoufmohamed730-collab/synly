import type { MapTheme } from "../lib/map-tiles";
import {
  MAP_STYLE_DARK_URL,
  MAP_STYLE_LIGHT_URL,
  getMapStyleUrl,
} from "../lib/map-tiles";

export type { MapTheme } from "../lib/map-tiles";

/**
 * Legacy tile-layer component. MapLibre owns the basemap style through
 * `MapLibreMap` / `getMapStyleUrl`, so this intentionally renders no tiles and
 * keeps the older import path working without any Leaflet raster layer.
 */
export function MapTiles({ theme }: { theme: MapTheme }) {
  // Read the URL so the mapping is exercised even if a caller renders this
  // standalone; the actual canvas is created by MapLibreMap.
  void getMapStyleUrl(theme);
  return null;
}
