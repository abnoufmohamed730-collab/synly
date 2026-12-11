import { useEffect, useRef, useState } from "react";
import { useMap, TileLayer } from "react-leaflet";
import { useTheme } from "next-themes";
import { fallbackTileAttribution, fallbackTileUrl, getThemeTiles, type MapTheme } from "../lib/map-tiles";

/** Switch to OSM after repeated Carto failures so one bad tile can't blank the map. */
const FALLBACK_AFTER_ERRORS = 3;

export function MapTiles() {
  const { resolvedTheme } = useTheme();
  const theme: MapTheme = resolvedTheme === "dark" ? "dark" : "light";
  const [useFallback, setUseFallback] = useState(false);
  const errorsRef = useRef(0);
  const map = useMap();

  useEffect(() => {
    // Theme change: give the new basemap a fresh chance before falling back.
    errorsRef.current = 0;
    setUseFallback(false);
  }, [theme]);

  const active = useFallback
    ? { url: fallbackTileUrl, attribution: fallbackTileAttribution }
    : getThemeTiles();

  useEffect(() => {
    // Tiles are keyless OSM in both themes; apply the theme filter to the raster
    // tile pane only (never markers/popups/routes/controls). Skip for custom
    // non-OSM providers so they aren't corrupted by the OSM invert filter.
    const container = map.getContainer();
    const useOsmTiles = active.url.includes("tile.openstreetmap.org");
    container.classList.toggle("map-tiles--theme-light", useOsmTiles && theme === "light");
    container.classList.toggle("map-tiles--theme-dark", useOsmTiles && theme === "dark");
    return () => {
      container.classList.remove("map-tiles--theme-light", "map-tiles--theme-dark");
    };
  }, [map, theme, active.url]);

  const handleTileError = () => {
    if (useFallback) return;
    errorsRef.current += 1;
    if (errorsRef.current >= FALLBACK_AFTER_ERRORS) setUseFallback(true);
  };

  return (
    <TileLayer
      url={active.url}
      attribution={active.attribution}
      subdomains="abcd"
      detectRetina
      eventHandlers={{ tileerror: handleTileError }}
    />
  );
}