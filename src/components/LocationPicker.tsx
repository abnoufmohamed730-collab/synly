import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";
import { MapPin, Navigation } from "lucide-react";
import { toast } from "sonner";
import { mapTileAttribution, mapTileUrl } from "../lib/map-config";
import { LOCATION_ZOOM } from "../lib/location";
import { FLY_TO_DURATION, flyToLocation, MAP_MOTION_OPTIONS } from "../lib/map-motion";
import { useGeolocation } from "../hooks/use-geolocation";
import { useLanguage } from "../context/language-context";

const customIcon = new L.Icon({
  iconUrl: markerIcon,
    iconRetinaUrl: markerIcon2x,
    shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

interface LocationPickerProps {
  value: { lat: number; lng: number } | null;
  onChange: (coords: { lat: number; lng: number }) => void;
}

function ClickHandler({ onChange }: { onChange: (coords: { lat: number; lng: number }) => void }) {
  useMapEvents({
    click(e) {
      onChange({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

function PickerFocus({ target, nonce }: { target: { lat: number; lng: number } | null; nonce: number }) {
  const map = useMap();
  const lastKey = useRef<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const key = `${target.lat.toFixed(6)},${target.lng.toFixed(6)}:${nonce}`;
    if (lastKey.current === key) return;
    lastKey.current = key;
    flyToLocation(map, target.lat, target.lng, LOCATION_ZOOM, FLY_TO_DURATION);
  }, [map, target, nonce]);

  return null;
}

export function LocationPicker({ value, onChange }: LocationPickerProps) {
  const { t } = useLanguage();
  const [tilesFailed, setTilesFailed] = useState(false);
  const { hydrated, position, requestLocation } = useGeolocation();
  const [focusNonce, setFocusNonce] = useState(0);
  const hasAutoFilledRef = useRef(false);

  useEffect(() => {
    if (!hydrated || value || !position || hasAutoFilledRef.current) return;
    hasAutoFilledRef.current = true;
    onChange({ lat: position.lat, lng: position.lng });
    setFocusNonce((current) => current + 1);
  }, [hydrated, value, position, onChange]);

  const handleUseMyLocation = async () => {
    const result = await requestLocation({ allowPrompt: true });
    if (result.status === "granted" && result.position) {
      onChange({ lat: result.position.lat, lng: result.position.lng });
      setFocusNonce((current) => current + 1);
    } else if (result.status === "denied") {
      toast.error(t("map.gpsDenied"));
    } else if (result.status === "unavailable" || result.status === "timeout") {
      toast.error(t("map.locationUnavailable"));
    }
  };

  const center: [number, number] = value ? [value.lat, value.lng] : position ? [position.lat, position.lng] : [30.0444, 31.2357];
  const focusTarget = value ?? position;

  return (
    <div className="relative rounded-xl overflow-hidden border border-white/10 h-56 w-full">
      {tilesFailed && <div role="status" className="absolute bottom-3 start-3 z-[1000] max-w-xs rounded-lg bg-slate-950/90 px-3 py-2 text-xs text-amber-100">{t("map.tilesUnavailable")}</div>}
      {/* Wheel zoom is intentionally off so page scrolling isn't hijacked;
      programmatic focus moves still use the smoothed flyTo below. */}
      <MapContainer
        center={center}
        zoom={13}
        {...MAP_MOTION_OPTIONS}
        scrollWheelZoom={false}
        style={{ width: "100%", height: "100%", background: "#090A0F" }}
      >
        <TileLayer attribution={mapTileAttribution} url={mapTileUrl} eventHandlers={{ tileerror: () => setTilesFailed(true), tileload: () => setTilesFailed(false) }} />
        <ClickHandler onChange={onChange} />
        <PickerFocus target={focusTarget} nonce={focusNonce} />
        {value && <Marker position={[value.lat, value.lng]} icon={customIcon} />}
      </MapContainer>

      <div className="absolute top-3 start-3 z-[1000] flex items-center gap-2 rounded-xl bg-slate-950/80 backdrop-blur-md border border-white/10 px-3 py-2 text-xs text-slate-300">
        <MapPin className="h-3.5 w-3.5 text-blue-400" />
        {value
          ? `${value.lat.toFixed(4)}, ${value.lng.toFixed(4)}`
          : "Click to pin location"}
      </div>

      <button
        type="button"
        onClick={handleUseMyLocation}
        className="absolute bottom-3 start-3 z-[1000] inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-xs font-medium text-slate-300 backdrop-blur-md transition-colors hover:bg-white/10"
      >
        <Navigation className="h-3.5 w-3.5 text-blue-400" />
        {t("map.useMyLocation")}
      </button>
    </div>
  );
}
