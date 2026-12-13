import { useEffect, useMemo, type ReactNode } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MLMap } from "maplibre-gl";
import { useMapLibre, whenMapStyleReady } from "./MapLibreContext";
import { useLanguage } from "../context/language-context-instance";
import type { NearbyCenter } from "../services/request-service";
import type { MapTheme } from "../lib/map-tiles";

/**
 * Maplibre-gl's generated typings export Map/Point but not Marker/Popup/
 * LngLatBounds in this build. The runtime exports those classes; a narrow
 * structural type keeps the overlay code type-safe without `any` leaking.
 */
interface MLMarkerInstance {
  setLngLat(coordinates: [number, number]): MLMarkerInstance;
  addTo(map: MLMap): MLMarkerInstance;
  remove(): void;
  setPopup(popup: unknown): MLMarkerInstance;
  togglePopup(): void;
  getElement(): HTMLElement;
}

type MLMarker = new (options: {
  element: HTMLElement;
  anchor?: "center" | "top" | "bottom" | "left" | "right" | "bottom-left" | "bottom-right" | "top-left" | "top-right";
}) => MLMarkerInstance;

interface MLPopupInstance {
  setLngLat(coordinates: [number, number]): MLPopupInstance;
  setDOMContent(node: Node): MLPopupInstance;
  addTo(map: MLMap): MLPopupInstance;
  remove(): void;
  isOpen(): boolean;
}

type MLPopup = new (options: {
  offset?: number;
  closeButton?: boolean;
  closeOnClick?: boolean;
  className?: string;
}) => MLPopupInstance;

const ML = maplibregl as unknown as {
  Marker: MLMarker;
  Popup: MLPopup;
};

export function CenterMarker({
  center,
  destinationId,
  onSelect,
}: {
  center: NearbyCenter;
  destinationId: string | null;
  onSelect: (center: NearbyCenter) => void;
}) {
  const map = useMapLibre();
  const { t } = useLanguage();

  useEffect(() => {
    if (!map) return;

    const el = document.createElement("div");
    el.className = "synly-center-marker";
    el.setAttribute("role", "button");
    el.tabIndex = 0;
    el.setAttribute("aria-label", center.name);
    el.style.cssText = [
      "width:32px",
      "height:32px",
      "border-radius:12px",
      "background:#f97316",
      "border:2px solid #fff",
      "box-shadow:0 4px 16px rgba(249,115,22,.55)",
      "display:grid",
      "place-items:center",
      "color:#fff",
      "font-weight:800",
      "font-size:15px",
      "cursor:pointer",
      "user-select:none",
    ].join(";");
    el.textContent = destinationId === center.id ? "★" : "S";

    const popup = new ML.Popup({
      offset: 24,
      closeButton: true,
      closeOnClick: true,
      className: "synly-center-popup",
    });

    const content = document.createElement("div");
    content.className = "min-w-40 space-y-2 p-1";

    const title = document.createElement("strong");
    title.textContent = center.name;
    content.appendChild(title);

    const type = document.createElement("p");
    type.className = "text-xs opacity-70";
    type.textContent = center.service_type;
    content.appendChild(type);

    const status = document.createElement("p");
    status.className = "text-xs";
    status.textContent = t("map.centerPopupStatus", {
      distance: center.distance_km.toFixed(1),
      unit: t("common.km"),
      status: center.open_now ? t("common.openNow") : t("common.closed"),
    });
    content.appendChild(status);

    const button = document.createElement("button");
    button.type = "button";
    button.className = `w-full rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors interactive-scale ${
      destinationId === center.id
        ? "bg-blue-600 text-white hover:bg-blue-700"
        : "border border-border bg-card text-foreground hover:bg-accent"
    }`;
    button.textContent = t("map.routeToCenter", { name: center.name });
    button.addEventListener("click", () => {
      onSelect(center);
      popup.remove();
    });
    content.appendChild(button);

    popup.setDOMContent(content);
    popup.setLngLat([center.longitude, center.latitude]);

    const marker = new ML.Marker({ element: el, anchor: "center" })
      .setLngLat([center.longitude, center.latitude])
      .addTo(map);
    marker.setPopup(popup);
    el.addEventListener("click", () => marker.togglePopup());

    return () => {
      marker.remove();
    };
  }, [
    map,
    center.id,
    center.latitude,
    center.longitude,
    center.name,
    center.service_type,
    center.distance_km,
    center.open_now,
    destinationId,
    onSelect,
    t,
    center,
  ]);

  return null;
}

/**
 * A GeoJSON circle layer for the GPS accuracy radius. MapLibre circle layers are
 * rendered by the same WebGL canvas as the basemap, so there are no separate
 * raster tile images or CSS filters involved.
 */
export function AccuracyCircle({
  position,
}: {
  position: { lat: number; lng: number; accuracy?: number | null };
}) {
  const map = useMapLibre();
  const sourceId = "synly-accuracy-source";
  const layerId = "synly-accuracy-layer";

  const feature = useMemo<{
    type: "Feature";
    properties: { radius: number };
    geometry: { type: "Point"; coordinates: [number, number] };
  }>(
    () => ({
      type: "Feature",
      properties: { radius: Math.max(0, position.accuracy ?? 0) },
      geometry: {
        type: "Point",
        coordinates: [position.lng, position.lat],
      },
    }),
    [position.lat, position.lng, position.accuracy],
  );

  useEffect(() => {
    if (!map) return;

    const addLayers = () => {
      if (!map.getSource(sourceId)) {
        map.addSource(sourceId, {
          type: "geojson",
          data: feature,
        });
      }
      if (!map.getLayer(layerId)) {
        map.addLayer({
          id: layerId,
          type: "circle",
          source: sourceId,
          paint: {
            "circle-radius": ["/", ["get", "radius"], 4],
            "circle-color": "#3b82f6",
            "circle-opacity": 0.12,
            "circle-stroke-color": "#3b82f6",
            "circle-stroke-width": 1,
          },
        });
      }
    };

    const sync = whenMapStyleReady(map, addLayers);

        return () => {
          sync();
          if (map.getLayer(layerId)) map.removeLayer(layerId);
          if (map.getSource(sourceId)) map.removeSource(sourceId);
        };
      }, [map, feature]);

  useEffect(() => {
    if (!map) return;
    const source = map.getSource(sourceId) as { setData(data: unknown): void } | undefined;
    source?.setData(feature);
  }, [map, feature]);

  return null;
}

/** Small helper so overlay callers can compose a marker and its popup/aria. */
export function MapOverlay({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
