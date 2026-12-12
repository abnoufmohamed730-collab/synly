import { useEffect, useMemo, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MLMap } from "maplibre-gl";
import { useMapLibre } from "./MapLibreContext";
import {
  useInterpolatedHeading,
  useInterpolatedPosition,
  type MapCoords,
} from "../lib/map-interpolation";

interface MLMarkerInstance {
  setLngLat(coordinates: [number, number]): MLMarkerInstance;
  addTo(map: MLMap): MLMarkerInstance;
  remove(): void;
  setPopup(popup: unknown): MLMarkerInstance;
}

type MLMarker = new (options: { element: HTMLElement; anchor?: "center" | "bottom" }) => MLMarkerInstance;

interface MLPopupInstance {
  setText(text: string): MLPopupInstance;
  remove(): void;
}

type MLPopup = new (options: { offset?: number; closeButton?: boolean; closeOnClick?: boolean }) => MLPopupInstance;

const ML = maplibregl as unknown as {
  Marker: MLMarker;
  Popup: MLPopup;
};

export interface MovingMarkerProps {
  position: MapCoords;
  /** Compass bearing in degrees (0 = north) when the device reports movement. */
  heading?: number | null;
  label: string;
  /** Optional custom icon element; the default live dot includes a rotatable arrow. */
  icon?: HTMLElement;
}

/**
 * A marker that glides between coordinate updates with rAF (time-based, so the
 * speed is independent of the display refresh rate) and eases its bearing when
 * heading data is available.
 *
 * The icon is memoized and the rotor is rotated directly on the marker element,
 * so heading updates never replace the DOM node (which would flash/restart the
 * ping animation). The component is entity-agnostic: it renders the live user
 * location today and can be reused for a technician/vehicle marker when the
 * parent supplies position/heading updates.
 */
export function SmoothMovingMarker({ position, heading = null, label, icon }: MovingMarkerProps) {
  const map = useMapLibre();
  const smoothedPosition = useInterpolatedPosition(position);
  const smoothedHeading = useInterpolatedHeading(heading);
  const markerElement = useMemo(() => icon ?? createLiveDotIcon(), [icon]);
  const markerRef = useRef<MLMarkerInstance | null>(null);
  const popupRef = useRef<MLPopupInstance | null>(null);

  useEffect(() => {
    if (!map) return;

    const popup = new ML.Popup({ offset: 16, closeButton: false, closeOnClick: false }).setText(label);
    const marker = new ML.Marker({ element: markerElement, anchor: "center" })
      .setLngLat([smoothedPosition.lng, smoothedPosition.lat])
      .addTo(map);
    marker.setPopup(popup);

    markerRef.current = marker;
    popupRef.current = popup;

    return () => {
      marker.remove();
      markerRef.current = null;
      popupRef.current = null;
    };
  }, [map, markerElement, smoothedPosition.lng, smoothedPosition.lat, label]);

  useEffect(() => {
    markerRef.current?.setLngLat([smoothedPosition.lng, smoothedPosition.lat]);
    const rotor = markerElement.querySelector<HTMLElement>(".synly-live-dot-rotor");
    if (rotor) {
      rotor.style.transform = smoothedHeading === null ? "" : `rotate(${smoothedHeading}deg)`;
    }
  }, [markerElement, smoothedPosition.lat, smoothedPosition.lng, smoothedHeading]);

  useEffect(() => {
    popupRef.current?.setText(label);
  }, [label]);

  return null;
}

/**
 * Stable live-location dot: a pulsing blue core with a white arrow that points
 * in the direction of travel. The rotor is the only element that rotates, so
 * the ping/pulse animation stays intact while the bearing eases.
 */
function createLiveDotIcon(): HTMLElement {
  const el = document.createElement("div");
  el.className = "synly-live-dot";
  el.innerHTML = `
    <div class="synly-live-dot-rotor" style="position:relative;width:24px;height:24px;transform-origin:50% 50%;will-change:transform;">
      <div class="absolute inset-0 rounded-full bg-blue-500/30 animate-ping"></div>
      <div style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6;border:2px solid #ffffff;box-shadow:0 0 14px rgba(59,130,246,0.65);"></div>
      <svg viewBox="0 0 24 24" width="13" height="13" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);fill:#ffffff;pointer-events:none;" aria-hidden="true">
        <path d="M12 2.5 15.2 9h-3.2v6.5H10.8V9H6.8z"/>
      </svg>
    </div>
  `;
  return el;
}
