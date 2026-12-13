/**
 * Arabic vector label helper + a typed store/POI layer abstraction for MapLibre.
 *
 * Lets localized (Arabic) labels and store/merchant pins (repair centers,
 * spare-parts shops, gas stations, vendor pins) be fed into the map cleanly
 * without rewriting the core map component. Framework-agnostic (maplibre-gl only).
 */
import type { Map as MLMap, MapMouseEvent } from "maplibre-gl";

export type LabelProperties = Record<string, string | number | undefined>;

/** Layer-scoped map event (adds `features`, absent on the base mouse event). */
type LayerEvent = MapMouseEvent & {
  features?: GeoJSON.Feature<GeoJSON.Geometry, LabelProperties>[];
};

/** Pick an Arabic/localized name, falling back to the English/generic name. */
export function pickArabicLabel(props: LabelProperties): string {
  const arabic =
    props["name:ar"] ?? props["name_ar"] ?? props["name-ar"] ?? props["name:ar-LY"] ?? props["name:arEG"];
  const english = props.name ?? props["name:en"] ?? props["name_en"];
  const value = arabic ?? english ?? "";
  return typeof value === "number" ? String(value) : value;
}

export interface StorePoint {
  id: string;
  lat: number;
  lng: number;
  name: string;
  /** Optional Arabic name override; falls back to `name` via pickArabicLabel. */
  nameAr?: string;
  category?: string;
}

export interface StoreCollectionOptions {
  sourceId: string;
  stores: StorePoint[];
  /** Prefer Arabic labels when present (default true). */
  arabicLabels?: boolean;
  /** Enable point clustering (default true). */
  cluster?: boolean;
  clusterMaxZoom?: number;
  clusterRadius?: number;
  onSelect?: (id: string | undefined, coordinates: [number, number]) => void;
  onHoverChange?: (hovered: boolean) => void;
}

export interface StoreLayers {
  sourceId: string;
  labelLayerId: string;
  circleLayerId: string;
  clusterLayerId: string | null;
}

function toFeatureCollection(
  stores: StorePoint[],
): GeoJSON.FeatureCollection<GeoJSON.Point, LabelProperties> {
  return {
    type: "FeatureCollection",
    features: stores.map((store) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [store.lng, store.lat] },
      properties: {
        id: store.id,
        name: store.name,
        "name:ar": store.nameAr,
        category: store.category,
      },
    })),
  };
}

/**
 * Add a store/POI GeoJSON source with circle + symbol (Arabic-aware label) layers
 * and optional clustering. Idempotent per sourceId (removes prior layers/source).
 * Returns the created layer ids; click/hover are wired to the optional callbacks.
 */
export function addStoreLayers(map: MLMap, options: StoreCollectionOptions): StoreLayers {
  const {
    sourceId,
    stores,
    arabicLabels = true,
    cluster = true,
    clusterMaxZoom = 14,
    clusterRadius = 40,
    onSelect,
    onHoverChange,
  } = options;

  for (const id of [`${sourceId}-label`, `${sourceId}-circle`, `${sourceId}-cluster`]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource(sourceId)) map.removeSource(sourceId);

  map.addSource(sourceId, {
    type: "geojson",
    data: toFeatureCollection(stores),
    cluster,
    clusterMaxZoom,
    clusterRadius,
  });

  if (cluster) {
    map.addLayer({
      id: `${sourceId}-cluster`,
      type: "circle",
      source: sourceId,
      filter: ["has", "point_count"],
      paint: {
        "circle-color": "#2563eb",
        "circle-radius": ["step", ["get", "point_count"], 12, 20, 18, 50, 24],
        "circle-opacity": 0.8,
      },
    });
  }

  map.addLayer({
    id: `${sourceId}-circle`,
    type: "circle",
    source: sourceId,
    filter: cluster ? ["!", ["has", "point_count"]] : undefined,
    paint: {
      "circle-color": "#2563eb",
      "circle-radius": 6,
      "circle-stroke-color": "#ffffff",
      "circle-stroke-width": 1.5,
    },
  });

  map.addLayer({
    id: `${sourceId}-label`,
    type: "symbol",
    source: sourceId,
    filter: cluster ? ["!", ["has", "point_count"]] : undefined,
    layout: {
      "text-field": arabicLabels ? ["get", "name:ar"] : ["get", "name"],
      "text-font": ["Open Sans Regular"],
      "text-size": 12,
      "text-offset": [0, 1.2],
      "text-anchor": "top",
    },
    paint: {
      "text-color": "#111111",
      "text-halo-color": "#ffffff",
      "text-halo-width": 1,
    },
  });

  const handleClick = (e: LayerEvent) => {
    const properties = e.features?.[0]?.properties;
    const id = properties?.id;
    onSelect?.(typeof id === "string" ? id : undefined, e.lngLat.toArray());
  };
  const handleMove = (e: LayerEvent) => {
    onHoverChange?.(Boolean(e.features?.length));
  };

  map.on("click", `${sourceId}-circle`, handleClick);
  map.on("click", `${sourceId}-label`, handleClick);
  map.on("mousemove", `${sourceId}-circle`, handleMove);
  map.on("mousemove", `${sourceId}-label`, handleMove);

  return {
    sourceId,
    labelLayerId: `${sourceId}-label`,
    circleLayerId: `${sourceId}-circle`,
    clusterLayerId: cluster ? `${sourceId}-cluster` : null,
  };
}