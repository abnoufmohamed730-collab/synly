import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Circle,
  Popup,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { createPortal } from "react-dom";
import { Navigation, Radar, AlertCircle, Plus, Minus, X, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../context/language-context";
import { mapTileAttribution, mapTileUrl } from "../lib/map-config";
import { LOCATION_ZOOM } from "../lib/location";
import { FLY_TO_DURATION, flyToLocation, MAP_MOTION_OPTIONS } from "../lib/map-motion";
import { useGeolocation } from "../hooks/use-geolocation";
import type { LocationRequestResult } from "../lib/location";
import type { NearbyCenter } from "../services/request-service";

interface MapComponentProps {
  center?: [number, number];
  zoom?: number;
  onLocate?: () => void;
  onMapDragStart?: () => void;
  onUserLocation?: (position: { lat: number; lng: number }) => void;
  centers?: NearbyCenter[];
}

const createCenterIcon = () => L.divIcon({
  className: "synly-center-marker",
  html: '<div style="width:32px;height:32px;border-radius:12px;background:#f97316;border:2px solid #fff;box-shadow:0 4px 16px rgba(249,115,22,.55);display:grid;place-items:center;color:#fff;font-weight:800;font-size:15px">S</div>',
  iconSize: [32, 32],
  iconAnchor: [16, 16],
});

const createLiveDotIcon = (heading?: number): L.DivIcon =>
  L.divIcon({
    className: "synly-live-dot",
    html: `
      <div style="position:relative;width:24px;height:24px;${heading ? `transform:rotate(${heading}deg);transform-origin:center;` : ""}">
        <div class="absolute inset-0 rounded-full bg-blue-500/30 animate-ping"></div>
        <div style="position:absolute;inset:0;border-radius:9999px;background:#3b82f6;border:2px solid #ffffff;box-shadow:0 0 14px rgba(59,130,246,0.65);"></div>
      </div>
    `,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });

// Permission notification card (side/corner glassmorphic)
function PermissionCard({
  state,
  onAllow,
  onDismiss,
  onRetry,
  t,
}: {
  state: "prompt" | "denied";
  onAllow: () => void;
  onDismiss: () => void;
  onRetry: () => void;
  t: (key: string) => string;
}) {
  const isPrompt = state === "prompt";
  const title = isPrompt ? t("map.permissionTitle") : t("map.permissionDeniedTitle");
  const desc = isPrompt ? t("map.permissionDesc") : t("map.permissionDeniedDesc");
  const primaryLabel = isPrompt ? t("map.permissionAllow") : t("map.permissionRetry");
  const secondaryLabel = isPrompt ? t("map.permissionDismiss") : "";

  return (
    <div
      className="fixed end-4 top-1/2 -translate-y-1/2 z-[1000] w-80 max-w-[90vw] glass-sheet rounded-2xl p-4 shadow-2xl border border-white/10 animate-slide-in-right"
      role="dialog"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">{desc}</p>
        </div>
        <button
          onClick={onDismiss}
          className="flex-shrink-0 p-1 text-slate-400 hover:text-white transition-colors"
          aria-label={isPrompt ? t("map.permissionDismiss") : t("common.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <button
          onClick={isPrompt ? onAllow : onRetry}
          className="flex-1 glass-btn py-2 px-3 bg-blue-500/20 border-blue-500/40 text-blue-400 hover:bg-blue-500/30 text-sm font-medium"
        >
          {primaryLabel}
        </button>
        {isPrompt && (
          <button
            onClick={onDismiss}
            className="flex-1 glass-btn py-2 px-3 border-white/10 text-slate-300 hover:bg-white/10 text-sm font-medium"
          >
            {secondaryLabel}
          </button>
        )}
      </div>
    </div>
  );
}

// Component to handle geolocation, live follow, and recenter button
function LocationMarker({
  onLocate,
  onMapDragStart,
  onUserLocation,
}: {
  onLocate?: () => void;
  onMapDragStart?: () => void;
  onUserLocation?: (position: { lat: number; lng: number }) => void;
}) {
  const map = useMap();
  const { t } = useLanguage();
  const {
    hydrated,
    position,
    permission,
    status,
    tracking,
    dismissed,
    setTracking,
    requestLocation,
    dismissLocation,
  } = useGeolocation();

  const onLocateRef = useRef(onLocate);
  const onMapDragStartRef = useRef(onMapDragStart);
  const onUserLocationRef = useRef(onUserLocation);
  const hasInteractedRef = useRef(false);
  const hasInitialFocusRef = useRef(false);
  const lastFocusNonceRef = useRef(-1);
  const focusAnimationRef = useRef(false);
  const focusTimerRef = useRef<number | null>(null);
  const [focusNonce, setFocusNonce] = useState(0);

  useEffect(() => {
    onLocateRef.current = onLocate;
  }, [onLocate]);

  useEffect(() => {
    onMapDragStartRef.current = onMapDragStart;
  }, [onMapDragStart]);

  useEffect(() => {
    onUserLocationRef.current = onUserLocation;
  }, [onUserLocation]);

  useEffect(() => {
    const handleDragStart = () => {
      hasInteractedRef.current = true;
      focusAnimationRef.current = false;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      setTracking(false);
      onMapDragStartRef.current?.();
    };
    map.on("dragstart", handleDragStart);
    return () => {
      map.off("dragstart", handleDragStart);
    };
  }, [map, setTracking]);

  // Expose the current zoom on the map container for E2E/automation checks, and
  // clear the focus-flight guard once the map settles.
  useEffect(() => {
    const container = map.getContainer();
    const updateZoom = () => {
      container.dataset.zoom = String(map.getZoom());
    };
    const handleMoveEnd = () => {
      focusAnimationRef.current = false;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
    updateZoom();
    map.on("zoomend", updateZoom);
    map.on("moveend", handleMoveEnd);
    return () => {
      map.off("zoomend", updateZoom);
      map.off("moveend", handleMoveEnd);
    };
  }, [map]);

  useEffect(() => {
    if (!position) return;
    onUserLocationRef.current?.({ lat: position.lat, lng: position.lng });
  }, [position]);

  // Restore the persisted/granted location once on mount, and explicitly recenter
  // after Allow/Refresh. User pans/drags take precedence over the initial view.
  // Only fly on the initial restore or a new explicit focus nonce; later position
  // updates while tracking must pan (below) instead of restarting a flyTo per GPS fix.
  useEffect(() => {
    if (!hydrated || !position) return;

    const isInitialFocus = !hasInitialFocusRef.current && focusNonce === 0;
    const isRequestedFocus = focusNonce !== lastFocusNonceRef.current;

    if (!isInitialFocus && !isRequestedFocus) return;
    if (isInitialFocus && hasInteractedRef.current) return;

    hasInitialFocusRef.current = true;
    lastFocusNonceRef.current = focusNonce;

    // Hold off live-follow pans until this flight settles so a watchPosition
    // update can't cancel the flyTo mid-animation.
    focusAnimationRef.current = true;
    if (focusTimerRef.current !== null) window.clearTimeout(focusTimerRef.current);
    focusTimerRef.current = window.setTimeout(() => {
      focusAnimationRef.current = false;
      focusTimerRef.current = null;
    }, (FLY_TO_DURATION + 0.2) * 1000);

    flyToLocation(map, position.lat, position.lng, LOCATION_ZOOM, FLY_TO_DURATION);
  }, [map, position, focusNonce, hydrated]);

  // While live follow is enabled, keep the map centered without forcing a zoom change.
  // Skip while a programmatic focus flight is running so it can't be cancelled.
  useEffect(() => {
    if (focusAnimationRef.current) return;
    if (!tracking || !position) return;
    map.panTo([position.lat, position.lng], { animate: true, duration: 0.3, easeLinearity: 0.25 });
  }, [map, tracking, position]);

  const handleSuccessfulRequest = useCallback((result: LocationRequestResult) => {
    if (result.status !== "granted" || !result.position) return;
    setTracking(true);
    setFocusNonce((current) => current + 1);
    onUserLocationRef.current?.({ lat: result.position.lat, lng: result.position.lng });
    onLocateRef.current?.();
  }, [setTracking]);

  const handleAllow = useCallback(async () => {
    const result = await requestLocation({ allowPrompt: true });
    handleSuccessfulRequest(result);
  }, [requestLocation, handleSuccessfulRequest]);

  const handleRetry = useCallback(async () => {
    const result = await requestLocation({ allowPrompt: true });
    handleSuccessfulRequest(result);
  }, [requestLocation, handleSuccessfulRequest]);

  const handleRefresh = useCallback(async () => {
    const result = await requestLocation({ allowPrompt: true });
    if (result.status === "granted" && result.position) {
      setFocusNonce((current) => current + 1);
      onUserLocationRef.current?.({ lat: result.position.lat, lng: result.position.lng });
      onLocateRef.current?.();
    } else if (result.status === "denied") {
      toast.error(t("map.gpsDenied"));
    } else if (result.status === "unavailable" || result.status === "timeout") {
      toast.error(t("map.locationUnavailable"));
    }
  }, [requestLocation, t]);

  const handleDismiss = useCallback(() => {
    dismissLocation();
  }, [dismissLocation]);

  const icon = useMemo(() => createLiveDotIcon(position?.heading), [position?.heading]);

  const statusContent =
    status === "loading"
      ? t("map.locating")
      : tracking
        ? t("map.trackingActive")
        : position
          ? t("map.trackingPaused")
          : status === "denied"
            ? t("map.gpsDenied")
            : status === "error"
              ? t("map.locationUnavailable")
              : null;

  const showPermissionCard = hydrated && !dismissed && (permission === "prompt" || permission === "denied" || permission === "unsupported");
  const cardState = permission === "denied" ? "denied" : "prompt";

  return (
    <>
      {/* Permission notification card (portaled above map/sidebar stacking) */}
      {showPermissionCard &&
        createPortal(
          <PermissionCard
            state={cardState}
            onAllow={handleAllow}
            onDismiss={handleDismiss}
            onRetry={handleRetry}
            t={t}
          />,
          document.body,
        )}

      {/* Live location marker + accuracy circle */}
      {position && (
        <Marker position={[position.lat, position.lng]} icon={icon}>
          <Popup>{t("map.myLocation")}</Popup>
        </Marker>
      )}

      {position && (
        <Circle
          center={[position.lat, position.lng]}
          radius={position.accuracy ?? 0}
          pathOptions={{ color: "#3b82f6", fillColor: "#3b82f6", fillOpacity: 0.12 }}
        />
      )}

      {/* Map controls: zoom in/out, refresh, recenter, live follow, status */}
      <div className="absolute top-20 end-4 z-[1000] flex flex-col items-end gap-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => map.zoomOut()}
            className="glass-btn h-10 w-10 rounded-xl shadow-lg text-white hover:bg-white/10 transition-all interactive-scale"
            title={t("common.zoomOut")}
            aria-label={t("common.zoomOut")}
          >
            <Minus className="h-5 w-5" />
          </button>
          <button
            onClick={() => map.zoomIn()}
            className="glass-btn h-10 w-10 rounded-xl shadow-lg text-white hover:bg-white/10 transition-all interactive-scale"
            title={t("common.zoomIn")}
            aria-label={t("common.zoomIn")}
          >
            <Plus className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={status === "loading"}
            className="glass-btn h-10 w-10 rounded-xl shadow-lg text-white hover:bg-white/10 transition-all interactive-scale"
            title={t("map.updateLocation")}
            aria-label={t("map.updateLocation")}
          >
            <RotateCw className="h-5 w-5" />
          </button>
          <button
            onClick={() => position && flyToLocation(map, position.lat, position.lng, map.getZoom(), FLY_TO_DURATION)}
            className="glass-btn h-10 w-10 rounded-xl shadow-lg text-blue-400 hover:bg-blue-500/10 transition-all interactive-scale"
            title={t("map.myLocation")}
            aria-label={t("map.myLocation")}
          >
            <Navigation className="h-5 w-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => setTracking(!tracking)}
          disabled={permission !== "granted"}
          className={`w-10 h-10 rounded-xl backdrop-blur-md border flex items-center justify-center shadow-lg transition-all interactive-scale ${
            tracking
              ? "bg-blue-500/20 border-blue-500/40 text-blue-400"
              : permission === "granted"
                ? "bg-slate-900/80 border-white/10 text-slate-400 hover:bg-slate-800"
                : "bg-slate-900/50 border-white/5 text-slate-500 cursor-not-allowed"
          }`}
          title={tracking ? t("map.liveFollowStop") : t("map.liveFollow")}
          aria-label={tracking ? t("map.liveFollowStop") : t("map.liveFollow")}
        >
          <Radar className="h-5 w-5" />
        </button>

        {statusContent && (
          <div
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-xl ${
              status === "error" || status === "denied"
                ? "bg-red-500/10 border-red-500/30 text-red-400"
                : status === "loading"
                  ? "bg-slate-900/80 border-white/10 text-slate-300"
                  : tracking
                    ? "bg-blue-500/10 border-blue-500/30 text-blue-400"
                    : "bg-slate-900/80 border-white/10 text-slate-300"
            }`}
          >
            {(status === "error" || status === "denied") ? (
              <AlertCircle className="h-3 w-3" />
            ) : (
              <Radar className="h-3 w-3" />
            )}
            <span>{statusContent}</span>
          </div>
        )}
      </div>
    </>
  );
}

export function MapComponent({
  center = [31.2001, 29.9187],
    zoom = 12,
  onLocate,
  onMapDragStart,
  onUserLocation,
  centers = [],
  }: MapComponentProps) {
    const { t } = useLanguage();
    const [tilesFailed, setTilesFailed] = useState(false);
    return (
    <div className="w-full h-full relative z-0">
      {tilesFailed && <div role="status" className="absolute bottom-4 start-4 z-[1000] max-w-xs rounded-xl border border-amber-300/30 bg-slate-950/90 px-4 py-3 text-sm text-amber-100 shadow-xl">{t("map.tilesUnavailable")}</div>}
      <MapContainer
        center={center}
        zoom={zoom}
        {...MAP_MOTION_OPTIONS}
        preferCanvas
        scrollWheelZoom={true}
        doubleClickZoom={true}
        touchZoom={true}
        style={{ width: "100%", height: "100%", background: "#090A0F" }}
        zoomControl={false}
      >
        <TileLayer attribution={mapTileAttribution} url={mapTileUrl} eventHandlers={{ tileerror: () => setTilesFailed(true), tileload: () => setTilesFailed(false) }} />
        <LocationMarker onLocate={onLocate} onMapDragStart={onMapDragStart} onUserLocation={onUserLocation} />
        {centers.map((serviceCenter) => (
          <Marker
            key={serviceCenter.id}
            position={[serviceCenter.latitude, serviceCenter.longitude]}
            icon={createCenterIcon()}
          >
            <Popup>
              <div className="min-w-36">
                <strong>{serviceCenter.name}</strong>
                <p>{serviceCenter.service_type}</p>
                <p>
                                  {t("map.centerPopupStatus", {
                                    distance: serviceCenter.distance_km.toFixed(1),
                                    unit: t("common.km"),
                                    status: serviceCenter.open_now ? t("common.openNow") : t("common.closed"),
                                  })}
                                </p>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
}
