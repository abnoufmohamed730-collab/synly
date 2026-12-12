import { createContext, useContext } from "react";
import type { Map as MLMap } from "maplibre-gl";

type MapLibreContextValue = MLMap | null;

export const MapLibreContext = createContext<MapLibreContextValue>(null);

/** Returns the live MapLibre map, or null before the first map frame. */
export function useMapLibre(): MLMap | null {
  return useContext(MapLibreContext);
}
