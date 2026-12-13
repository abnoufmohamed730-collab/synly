import { useEffect, useRef, useState } from "react";
import { MapPin, Navigation, Check } from "lucide-react";
import { toast } from "sonner";
import { useTheme } from "next-themes";
import { LOCATION_ZOOM } from "../lib/location";
import { FLY_TO_DURATION, flyToLocation } from "../lib/map-motion";
import { getPinMotionClasses, PIN_DROP_MS, type PinPhase } from "../lib/map-pin";
import { useGeolocation } from "../hooks/use-geolocation";
import { useLanguage } from "../context/language-context-instance";
import { MapLibreMap } from "./MapLibreMap";
import { useMapLibre } from "./MapLibreContext";
import { useReverseGeocode } from "../hooks/use-reverse-geocode";

const DEFAULT_CENTER = { lat: 30.0444, lng: 31.2357 };

interface LocationPickerProps {
  value: { lat: number; lng: number } | null;
  onChange: (coords: { lat: number; lng: number }) => void;
}

/**
 * Programmatic focus (flyTo at LOCATION_ZOOM) triggered by `nonce` changes only
 * (auto-fill / "use my location"). Mount and value-only changes don't fly, so
 * confirming or panning never yanks the map. A user drag wins over an in-flight
 * flight by invalidating the focus token and clearing its settle timer.
 */
function PickerFocus({ target, nonce }: { target: { lat: number; lng: number } | null; nonce: number }) {
  const map = useMapLibre();
  const lastNonce = useRef<number | null>(null);
  const focusToken = useRef(0);
  const focusTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!map) return;
    if (lastNonce.current === null) {
      lastNonce.current = nonce;
      return; // skip initial mount
    }
    if (lastNonce.current === nonce) return; // fly only on programmatic changes
    lastNonce.current = nonce;
    if (!target) return;

    const token = ++focusToken.current;
    if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);
    flyToLocation(map, target.lat, target.lng, LOCATION_ZOOM, FLY_TO_DURATION);
    focusTimer.current = window.setTimeout(() => {
      if (focusToken.current === token) focusTimer.current = null;
    }, (FLY_TO_DURATION + 0.2) * 1000);
  }, [map, nonce, target]);

  useEffect(() => {
    if (!map) return;
    const cancelFocus = () => {
      focusToken.current += 1;
      if (focusTimer.current !== null) {
        window.clearTimeout(focusTimer.current);
        focusTimer.current = null;
      }
    };
    map.on("dragstart", cancelFocus);
    return () => {
      map.off("dragstart", cancelFocus);
      if (focusTimer.current !== null) window.clearTimeout(focusTimer.current);
    };
  }, [map]);

  return null;
}

/**
 * Tracks the real viewport center and drives the pin's lift/drop phase. On
 * settle (moveend/zoomend) the center becomes the preview selection; committing
 * to the parent is left to the explicit actions (Confirm / Use my location /
 * auto-fill).
 */
function CenterWatcher({
  onCenter,
  onInteractionStart,
  onInteractionEnd,
}: {
  onCenter: (coords: { lat: number; lng: number }) => void;
  onInteractionStart: () => void;
  onInteractionEnd: () => void;
}) {
  const map = useMapLibre();

  useEffect(() => {
    if (!map) return;
    const onMoveEnd = () => {
      onInteractionEnd();
      const center = map.getCenter();
      onCenter({ lat: center.lat, lng: center.lng });
    };
    map.on("movestart", onInteractionStart);
    map.on("dragstart", onInteractionStart);
    map.on("zoomstart", onInteractionStart);
    map.on("moveend", onMoveEnd);
    map.on("zoomend", onMoveEnd);
    return () => {
      map.off("movestart", onInteractionStart);
      map.off("dragstart", onInteractionStart);
      map.off("zoomstart", onInteractionStart);
      map.off("moveend", onMoveEnd);
      map.off("zoomend", onMoveEnd);
    };
  }, [map, onCenter, onInteractionStart, onInteractionEnd]);

  return null;
}

/**
 * The pin is anchored to a zero-size point at the exact map center, then the
 * 36px icon is centered on that point (not the circle+tail column). The tail is
 * absolutely positioned below the circle, so the icon's center never drifts.
 */
function CenterPin({ phase }: { phase: PinPhase }) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[1000]"
      aria-hidden="true"
      data-testid="location-picker-pin-layer"
    >
      <div className="absolute left-1/2 top-1/2 h-0 w-0">
        <div className="absolute -translate-x-1/2 -translate-y-1/2">
          <div
            data-testid="location-picker-pin"
            className={`relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-blue-500 bg-white/90 backdrop-blur-sm transition-[transform,box-shadow] duration-200 ease-out motion-reduce:transition-none motion-reduce:transform-none dark:bg-slate-900/90 ${getPinMotionClasses(phase)}`}
          >
            <MapPin className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <span className="absolute left-1/2 top-full h-3 w-1.5 -translate-x-1/2 rounded-b-full bg-blue-500/70" />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Keeps `data-zoom` in sync with MapLibre so the map's current zoom is testable
 * and easy to inspect from the outside (the map itself stays the source of truth).
 */
function ZoomDataset() {
  const map = useMapLibre();

  useEffect(() => {
    if (!map) return;
    const container = map.getContainer();
    const sync = () => {
      container.dataset.zoom = String(map.getZoom());
    };
    sync();
    map.on("zoomend", sync);
    map.on("moveend", sync);
    return () => {
      map.off("zoomend", sync);
      map.off("moveend", sync);
    };
  }, [map]);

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
  const [pinPhase, setPinPhase] = useState<PinPhase>("idle");
  const [locationError, setLocationError] = useState<string | null>(null);
  const hasAutoFilledRef = useRef(false);
  const pinTimer = useRef<number | null>(null);

  // Stable initial view; the map moves via pan/flyTo rather than prop churn.
  const [initialCenter] = useState<[number, number]>(() =>
    value ? [value.lat, value.lng] : position ? [position.lat, position.lng] : [DEFAULT_CENTER.lat, DEFAULT_CENTER.lng],
  );

  const { label, loading, isFallback } = useReverseGeocode(center.lat, center.lng, lang);

  useEffect(
    () => () => {
      if (pinTimer.current !== null) window.clearTimeout(pinTimer.current);
    },
    [],
  );

  const handleInteractionStart = () => {
    if (pinTimer.current !== null) {
      window.clearTimeout(pinTimer.current);
      pinTimer.current = null;
    }
    setPinPhase("lifting");
  };

  const handleInteractionEnd = () => {
    setPinPhase("dropping");
    if (pinTimer.current !== null) window.clearTimeout(pinTimer.current);
    pinTimer.current = window.setTimeout(() => {
      pinTimer.current = null;
      setPinPhase("idle");
    }, PIN_DROP_MS);
  };

  useEffect(() => {
    if (!hydrated || value || !position || hasAutoFilledRef.current) return;
    hasAutoFilledRef.current = true;
    setCenter(position);
    setLocationError(null);
    onChange({ lat: position.lat, lng: position.lng });
    setFocusNonce((current) => current + 1);
  }, [hydrated, value, position, onChange]);

  const handleUseMyLocation = async () => {
    setLocationError(null);
    const result = await requestLocation({ allowPrompt: true });
    if (result.status === "granted" && result.position) {
      const next = { lat: result.position.lat, lng: result.position.lng };
      setCenter(next);
      onChange(next);
      setFocusNonce((current) => current + 1);
    } else if (result.status === "denied") {
      setLocationError(t("map.gpsDenied"));
    } else if (result.status === "timeout" || result.status === "unavailable") {
      setLocationError(t("map.locationUnavailable"));
    } else {
      setLocationError(t("map.locationPickError"));
    }
  };

  const handleConfirm = () => {
    setLocationError(null);
    onChange({ lat: center.lat, lng: center.lng });
    toast.success(t("map.locationConfirmed"));
  };

  return (
    <div className={`relative h-56 w-full overflow-hidden rounded-xl border border-white/10 ${resolvedTheme === "dark" ? "map-dark" : ""}`} data-testid="location-picker">
      {/* Wheel zoom stays off so page scrolling isn't hijacked; programmatic focus still uses the smoothed flyTo. */}
      <MapLibreMap
        center={initialCenter}
        zoom={13}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        scrollWheelZoom={false}
      >
        <ZoomDataset />
        <PickerFocus target={center} nonce={focusNonce} />
        <CenterWatcher
          onCenter={(coords) => setCenter(coords)}
          onInteractionStart={handleInteractionStart}
          onInteractionEnd={handleInteractionEnd}
        />
      </MapLibreMap>

      {/* Fixed center pin: stays at the viewport center while the map pans beneath it. */}
      <CenterPin phase={pinPhase} />

      {/* Address / coordinates card */}
      <div className="absolute top-2 start-2 end-2 z-[1000] rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs text-slate-200 backdrop-blur-md">
        <div className="flex items-center gap-1.5 font-medium">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-400" />
          <span className="line-clamp-2 break-words" data-testid="location-picker-address">
            {loading && !label ? t("map.addressLoading") : (label ?? t("map.addressLoading"))}
          </span>
          {!loading && isFallback && (
            <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
              {t("map.addressFallback")}
            </span>
          )}
        </div>
        <div className="mt-1 font-mono text-[10px] text-slate-400" data-testid="location-picker-coordinates">
          {t("map.coordinates")}: {center.lat.toFixed(5)}, {center.lng.toFixed(5)}
        </div>
        <div className="mt-1 text-[10px] leading-relaxed text-slate-400">{t("map.movePinHint")}</div>
      </div>

      {locationError && (
        <div
          role="alert"
          data-testid="location-picker-error"
          className="absolute bottom-14 start-2 end-2 z-[1000] rounded-xl border border-amber-400/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-100 backdrop-blur-md"
        >
          {locationError}
        </div>
      )}

      {/* Action controls */}
      <div className="absolute bottom-2 start-2 end-2 z-[1000] flex max-w-full items-center gap-2">
        <button
          type="button"
          onClick={handleUseMyLocation}
          data-testid="location-picker-use-my-location"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs font-medium text-slate-300 backdrop-blur-md transition-colors hover:bg-white/10"
        >
          <Navigation className="h-3.5 w-3.5 text-blue-400" />
          {t("map.useMyLocation")}
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          data-testid="location-picker-confirm-location"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-blue-400/30 bg-blue-600/80 px-3 py-2 text-xs font-medium text-white backdrop-blur-md transition-colors hover:bg-blue-500/90"
        >
          <Check className="h-3.5 w-3.5" />
          {t("map.confirmLocation")}
        </button>
      </div>
    </div>
  );
}
