import { useEffect, useRef, useState } from "react";
import { MapContainer, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { MapPin, Navigation, Check } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { LOCATION_ZOOM } from "../lib/location";
import { FLY_TO_DURATION, flyToLocation, MAP_MOTION_OPTIONS } from "../lib/map-motion";
import { useGeolocation } from "../hooks/use-geolocation";
import { useLanguage } from "../context/language-context";
import { MapTiles } from "./MapTiles";
import { useReverseGeocode } from "../hooks/use-reverse-geocode";

const DEFAULT_CENTER = { lat: 30.0444, lng: 31.2357 };

interface LocationPickerProps {
  value: { lat: number; lng: number } | null;
  onChange: (coords: { lat: number; lng: number }) => void;
}

/**
 * Programmatic focus (flyTo at LOCATION_ZOOM) triggered by `nonce` changes only
 * (auto-fill / "use my location"). Mount and value-only changes don't fly, so
 * confirming or panning never yanks the map.
 */
function PickerFocus({ target, nonce }: { target: { lat: number; lng: number } | null; nonce: number }) {
  const map = useMap();
  const lastNonce = useRef<number | null>(null);

  useEffect(() => {
    if (lastNonce.current === null) {
      lastNonce.current = nonce;
      return; // skip initial mount
    }
    if (lastNonce.current === nonce) return; // fly only on programmatic changes
    lastNonce.current = nonce;
    if (!target) return;
    flyToLocation(map, target.lat, target.lng, LOCATION_ZOOM, FLY_TO_DURATION);
  }, [map, nonce, target]);

  return null;
}

/**
 * Tracks the real viewport center and movement state. On settle (moveend/zoomend)
 * the center becomes the preview selection; committing to the parent is left to
 * the explicit actions (Confirm / Use my location / auto-fill).
 */
function CenterWatcher({
  onCenter,
  onMoving,
}: {
  onCenter: (coords: { lat: number; lng: number }) => void;
  onMoving: (moving: boolean) => void;
}) {
  useMapEvents({
    movestart: () => onMoving(true),
    dragstart: () => onMoving(true),
    moveend: (event) => {
      onMoving(false);
      const center = event.target.getCenter();
      onCenter({ lat: center.lat, lng: center.lng });
    },
    zoomend: (event) => {
      onMoving(false);
      const center = event.target.getCenter();
      onCenter({ lat: center.lat, lng: center.lng });
    },
  });
  return null;
}

export function LocationPicker({ value, onChange }: LocationPickerProps) {
  const { t, lang } = useLanguage();
  const { resolvedTheme } = useTheme();
  const { hydrated, position, requestLocation } = useGeolocation();
  const [focusNonce, setFocusNonce] = useState(0);
  const [center, setCenter] = useState<{ lat: number; lng: number }>(
    () => value ?? position ?? DEFAULT_CENTER,
  );
  const [moving, setMoving] = useState(false);
  const hasAutoFilledRef = useRef(false);

  // Stable initial view; the map moves via pan/flyTo rather than prop churn.
  const [initialCenter] = useState<[number, number]>(() =>
    value ? [value.lat, value.lng] : position ? [position.lat, position.lng] : [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
  );

  const { label, loading } = useReverseGeocode(center.lat, center.lng, lang);

  useEffect(() => {
    if (!hydrated || value || !position || hasAutoFilledRef.current) return;
    hasAutoFilledRef.current = true;
    setCenter(position);
    onChange({ lat: position.lat, lng: position.lng });
    setFocusNonce((current) => current + 1);
  }, [hydrated, value, position, onChange]);

  const handleUseMyLocation = async () => {
    const result = await requestLocation({ allowPrompt: true });
    if (result.status === "granted" && result.position) {
      const next = { lat: result.position.lat, lng: result.position.lng };
      setCenter(next);
      onChange(next);
      setFocusNonce((current) => current + 1);
    } else if (result.status === "denied") {
      toast.error(t("map.gpsDenied"));
    } else if (result.status === "unavailable" || result.status === "timeout") {
      toast.error(t("map.locationUnavailable"));
    }
  };

  const handleConfirm = () => {
    onChange({ lat: center.lat, lng: center.lng });
    toast.success(t("map.locationConfirmed"));
  };

  const focusTarget = value ?? position;

  return (
    <div className="relative rounded-xl overflow-hidden border border-white/10 h-56 w-full">
      {/* Wheel zoom stays off so page scrolling isn't hijacked; programmatic focus still uses the smoothed flyTo. */}
      <MapContainer
        center={initialCenter}
        zoom={13}
        {...MAP_MOTION_OPTIONS}
        scrollWheelZoom={false}
        style={{ width: "100%", height: "100%", background: resolvedTheme === "dark" ? "#090A0F" : "#f8fafc" }}
      >
        <MapTiles />
        <PickerFocus target={focusTarget} nonce={focusNonce} />
        <CenterWatcher onCenter={(coords) => setCenter(coords)} onMoving={(moving) => setMoving(moving)} />
      </MapContainer>

      {/* Fixed center pin: stays at the viewport center while the map pans beneath it. */}
      <div className="pointer-events-none absolute inset-0 z-[1000] flex items-center justify-center">
        <div className={`flex flex-col items-center transition-transform duration-200 ease-out ${moving ? "-translate-y-2" : "translate-y-0"}`}>
          <div className={`flex h-9 w-9 items-center justify-center rounded-full border-2 border-blue-500 bg-white/90 shadow-md backdrop-blur-sm transition-shadow dark:bg-slate-900/90 ${moving ? "shadow-blue-500/50" : "shadow-slate-900/20"}`}>
            <MapPin className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="mt-1 h-1.5 w-6 rounded-full bg-blue-500/70" />
        </div>
      </div>

      {/* Address / coordinates card */}
      <div className="absolute top-2 start-2 end-2 z-[1000] rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 backdrop-blur-md">
        <div className="flex items-center gap-1.5 font-medium">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-400" />
          <span className="truncate">{loading && !label ? t("map.addressLoading") : (label ?? t("map.addressLoading"))}</span>
        </div>
        <div className="mt-0.5 text-[10px] text-slate-400">
          {t("map.coordinates")}: {center.lat.toFixed(5)}, {center.lng.toFixed(5)}
        </div>
      </div>

      {/* Action controls */}
      <div className="absolute bottom-2 start-2 z-[1000] flex items-center gap-2">
        <button
          type="button"
          onClick={handleUseMyLocation}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs font-medium text-slate-300 backdrop-blur-md transition-colors hover:bg-white/10"
        >
          <Navigation className="h-3.5 w-3.5 text-blue-400" />
          {t("map.useMyLocation")}
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          className="inline-flex items-center gap-1.5 rounded-xl border border-blue-400/30 bg-blue-600/80 px-3 py-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-blue-500/90"
        >
          <Check className="h-3.5 w-3.5" />
          {t("map.confirmLocation")}
        </button>
      </div>
    </div>
  );
}
