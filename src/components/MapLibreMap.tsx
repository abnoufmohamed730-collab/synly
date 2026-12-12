import * as maplibregl from "maplibre-gl";
import type { Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { getMapStyleUrl, type MapTheme } from "../lib/map-tiles";
import { MapLibreContext, useMapLibre } from "./MapLibreContext";

export interface MapLibreMapProps {
  center: [number, number];
  zoom: number;
  theme: MapTheme;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  scrollWheelZoom?: boolean;
}

/**
 * Hosts a MapLibre GL canvas and provides the map instance to child map
 * overlays. Style changes are applied with setStyle; the map instance itself
 * is created once and never recreated on theme changes.
 */
export function MapLibreMap({
  center,
  zoom,
  theme,
  children,
  className,
  style,
  scrollWheelZoom = true,
}: MapLibreMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);
  const themeRef = useRef(theme);
  const [map, setMap] = useState<MLMap | null>(null);
  const [styleUrl, setStyleUrl] = useState(getMapStyleUrl(theme));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const instance = new maplibregl.Map({
      container,
      style: getMapStyleUrl(theme),
      center: [center[1], center[0]],
      zoom,
      attributionControl: { compact: true },
      fadeDuration: 0,
      maxZoom: 22,
      scrollZoom: scrollWheelZoom,
    });

    setMap(instance);

    const syncView = () => {
      // getStyle() does not always expose the source URL; derive it from the
      // active theme so the data attribute stays stable for observers.
      const url = getMapStyleUrl(themeRef.current);
      setStyleUrl(url);
      container.dataset.mapStyle = url;
      container.dataset.zoom = String(instance.getZoom());
    };

    instance.on("style.load", syncView);
    instance.on("zoom", syncView);
    instance.on("move", syncView);
    syncView();

    return () => {
      instance.remove();
      setMap(null);
    };
    // Create exactly one map per mounted MapLibreMap.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme swaps swap the vector style; MapLibre preserves the camera.
  useEffect(() => {
    if (themeRef.current === theme) return;
    themeRef.current = theme;
    if (!map) return;
    map.setStyle(getMapStyleUrl(theme));
  }, [map, theme]);

  // Apply the initial camera once the map is ready. User pans/zooms after this
  // are not overwritten by prop changes.
  useEffect(() => {
    if (!map || initializedRef.current) return;
    initializedRef.current = true;
    map.jumpTo({ center: [center[1], center[0]], zoom });
  }, [map, center, zoom]);

  return (
    <div
      className={`relative h-full w-full ${className ?? ""}`}
      style={{
        background: theme === "dark" ? "#14171d" : "#f8fafc",
        ...style,
      }}
    >
      <div
        ref={containerRef}
        className={`absolute inset-0 ${theme === "dark" ? "map-dark" : ""}`}
        data-testid="maplibre-map"
        data-map-style={styleUrl}
        data-theme={theme}
        data-zoom={String(zoom)}
      />
      <MapLibreContext.Provider value={map}>{children}</MapLibreContext.Provider>
    </div>
  );
}
