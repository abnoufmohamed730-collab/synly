import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { Marker, Popup } from "react-leaflet";
import { useInterpolatedHeading, useInterpolatedPosition, type MapCoords } from "../lib/map-interpolation";

export interface MovingMarkerProps {
  position: MapCoords;
  /** Compass bearing in degrees (0 = north) when the device reports movement. */
  heading?: number | null;
  label: string;
  /** Optional custom icon; the default live dot includes a rotatable arrow. */
  icon?: L.DivIcon;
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
  const markerRef = useRef<L.Marker>(null);
  const smoothedPosition = useInterpolatedPosition(position);
  const smoothedHeading = useInterpolatedHeading(heading);
  const stableIcon = useMemo(() => icon ?? createLiveDotIcon(), [icon]);

  useEffect(() => {
    const element = markerRef.current?.getElement();
    const rotor = element?.querySelector<HTMLElement>(".synly-live-dot-rotor");
    if (rotor) {
      rotor.style.transform = smoothedHeading === null ? "" : `rotate(${smoothedHeading}deg)`;
    }
  }, [smoothedHeading, stableIcon, smoothedPosition.lat, smoothedPosition.lng]);

  return (
    <Marker ref={markerRef} position={[smoothedPosition.lat, smoothedPosition.lng]} icon={stableIcon}>
      <Popup>{label}</Popup>
    </Marker>
  );
}

/**
 * Stable live-location dot: a pulsing blue core with a white arrow that points
 * in the direction of travel. The rotor is the only element that rotates, so
 * the ping/pulse animation stays intact while the bearing eases.
 */
function createLiveDotIcon(): L.DivIcon {
  return L.divIcon({
    className: "synly-live-dot",
    html: `
      <div class="synly-live-dot-rotor" style="position:relative;width:24px;height:24px;transform-origin:50% 50%;will-change:transform;">
        <div class="absolute inset-0 rounded-full bg-blue-500/30 animate-ping"></div>
        <div style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6;border:2px solid #ffffff;box-shadow:0 0 14px rgba(59,130,246,0.65);"></div>
        <svg viewBox="0 0 24 24" width="13" height="13" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);fill:#ffffff;pointer-events:none;" aria-hidden="true">
          <path d="M12 2.5 15.2 9h-3.2v6.5H10.8V9H6.8z"/>
        </svg>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}