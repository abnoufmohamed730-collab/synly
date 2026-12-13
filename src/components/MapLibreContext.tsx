import { createContext, useContext } from "react";
import type { Map as MLMap } from "maplibre-gl";

type MapLibreContextValue = MLMap | null;

export const MapLibreContext = createContext<MapLibreContextValue>(null);

/** Returns the live MapLibre map, or null before the first map frame. */
export function useMapLibre(): MLMap | null {
  return useContext(MapLibreContext);
}

/**
 * Runs `apply` immediately when the style is already loaded, otherwise on the
 * next `style.load`. Returns an unsubscribe function.
 *
 * MapLibre throws "Style is not done loading" when a source/layer is added
 * before the initial style finishes. Overlays mount in that window, so they
 * must gate their source/layer creation on the style being ready. The listener
 * stays attached so layers are re-added after a theme-driven `setStyle`
 * (which wipes all sources and layers).
 */
export function whenMapStyleReady(map: MLMap, apply: () => void): () => void {
  const applyWhenReady = () => {
    if (map.isStyleLoaded()) apply();
  };
  applyWhenReady();
  map.on("style.load", applyWhenReady);
  return () => map.off("style.load", applyWhenReady);
}
