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
import { getMapStyleUrl, MAP_STYLE_FALLBACK, type MapTheme } from "../lib/map-tiles";
import { MapLibreContext, useMapLibre } from "./MapLibreContext";

/**
 * MapLibre derives its worker URL from the main chunk location by default.
 * In a bundled build that URL points at a file Vite did not emit, so workers
 * fail and the style loads but no tiles render. Serve the self-contained
 * worker from public/ and point MapLibre at it explicitly.
 */
function configureMaplibreWorker() {
  if (typeof window === "undefined") return;
  const workerUrl = new URL("maplibre-gl-worker.mjs", `${window.location.origin}/`).href;
  if (maplibregl.getWorkerUrl() !== workerUrl) {
    maplibregl.setWorkerUrl(workerUrl);
  }
}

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
  const styleLoadedRef = useRef(false);
  const fallbackRef = useRef(false);
  const [map, setMap] = useState<MLMap | null>(null);
  const [styleUrl, setStyleUrl] = useState(getMapStyleUrl(theme));

  // Initial map config captured once; the init effect below runs only on mount
  // and reads these so the map is never recreated when props change.
  const initialCenterRef = useRef(center);
  const initialZoomRef = useRef(zoom);
  const initialThemeRef = useRef(theme);
  const initialScrollZoomRef = useRef(scrollWheelZoom);

  // Create exactly one map per mounted MapLibreMap.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    configureMaplibreWorker();

    const instance = new maplibregl.Map({
      container,
      style: getMapStyleUrl(initialThemeRef.current),
      center: [initialCenterRef.current[1], initialCenterRef.current[0]],
      zoom: initialZoomRef.current,
      attributionControl: { compact: true },
      fadeDuration: 0,
      maxZoom: 22,
      scrollZoom: initialScrollZoomRef.current,
    });

    setMap(instance);

    instance.on("error", (event) => {
      const errorEvent = event as {
        error?: { message?: string; status?: number; url?: string };
      };
      console.error("[MapLibre] map error", {
        message: errorEvent.error?.message ?? String(event),
        status: errorEvent.error?.status,
        url: errorEvent.error?.url,
        styleLoaded: instance.isStyleLoaded(),
        loaded: instance.loaded(),
        tilesLoaded: instance.areTilesLoaded(),
      });
    });
    instance.on("styleimagemissing", (event) => {
      console.warn("[MapLibre] style image missing", event);
    });

    const syncView = () => {
      // getStyle() does not always expose the source URL; derive it from the
      // active theme so the data attribute stays stable for observers.
      const url = getMapStyleUrl(themeRef.current);
      setStyleUrl(url);
      container.dataset.mapStyle = url;
      container.dataset.zoom = String(instance.getZoom());
    };

    // Re-measure whenever the style (re)loads: the container can change size
    // during style swaps (panels, theme transitions, route overlays mounting)
    // and a stale canvas size is what produces blank/clipped map geometry.
    const handleStyleLoad = () => {
      syncView();
      instance.resize();
    };

    instance.on("style.load", handleStyleLoad);
    instance.on("zoom", syncView);
    instance.on("move", syncView);
    syncView();

    return () => {
      instance.remove();
      setMap(null);
    };
  }, []);

  // Fallback: if the primary style.json never loads (unavailable/blocked), swap
  // to the inline minimal style so labels + geometry still render. Fires once,
  // only if the primary style hasn't loaded, and never overrides a good style.
  useEffect(() => {
    if (!map) return;
    const onStyleLoad = () => {
      styleLoadedRef.current = true;
    };
    map.on("style.load", onStyleLoad);
    const timer = window.setTimeout(() => {
      if (styleLoadedRef.current || fallbackRef.current) return;
      fallbackRef.current = true;
      map.setStyle(MAP_STYLE_FALLBACK as unknown as Parameters<MLMap["setStyle"]>[0]);
    }, 10000);
    return () => {
      map.off("style.load", onStyleLoad);
      window.clearTimeout(timer);
    };
  }, [map]);

  // Keep the drawing surface in sync with the container. MapLibre does not
  // always observe size changes on its own, and a stale canvas is a common
  // cause of a blank/black map after layout changes or responsive resizing.
  useEffect(() => {
    if (!map) return;
    const container = containerRef.current;
    if (!container) return;

    const resize = () => map.resize();
    resize();

    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [map]);

  // Theme swaps swap the vector style; MapLibre preserves the camera.
  // Once the fallback is active we keep it (do not re-switch to the primary).
  useEffect(() => {
    if (themeRef.current === theme) return;
    themeRef.current = theme;
    if (!map) return;
    if (fallbackRef.current) return;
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
        // MapLibre's own stylesheet sets `.maplibregl-map { position: relative }`,
        // which overrides Tailwind's `absolute` utility (same specificity, later
        // sheet) and collapses this container to height 0. Inline positioning
        // wins the cascade and keeps the canvas filling the desktop viewport.
        style={{ position: "absolute", inset: 0 }}
        className={`${theme === "dark" ? "map-dark" : ""}`}
        data-testid="maplibre-map"
        data-map-style={styleUrl}
        data-theme={theme}
        data-zoom={String(zoom)}
      />
      <MapLibreContext.Provider value={map}>{children}</MapLibreContext.Provider>
    </div>
  );
}
