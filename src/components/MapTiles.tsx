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
    // Theme change: give the new Carto style a fresh chance before falling back.
    errorsRef.current = 0;
    setUseFallback(false);
  }, [theme]);

  const active = useFallback
    ? { url: fallbackTileUrl, attribution: fallbackTileAttribution }
    : getThemeTiles(theme);

  useEffect(() => {
    // The old global OSM dark filter would corrupt Carto Dark Matter; scope it
    // to the actual OSM raster fallback in dark mode.
    const container = map.getContainer();
    const useOsmDarkFilter = theme === "dark" && active.url.includes("tile.openstreetmap.org");
    container.classList.toggle("map-tiles--osm-dark", useOsmDarkFilter);
    return () => container.classList.remove("map-tiles--osm-dark");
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