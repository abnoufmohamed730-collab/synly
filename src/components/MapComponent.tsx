import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Circle,
  Polyline,
  Popup,
  useMap,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { createPortal } from "react-dom";
import { useTheme } from "next-themes";
import { Navigation, Radar, AlertCircle, Plus, Minus, X, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../context/language-context";
import { LOCATION_ZOOM } from "../lib/location";
import { FLY_TO_DURATION, flyToLocation, MAP_MOTION_OPTIONS } from "../lib/map-motion";
import { useGeolocation } from "../hooks/use-geolocation";
import { MapTiles } from "./MapTiles";
import type { LocationRequestResult } from "../lib/location";
import type { NearbyCenter } from "../services/request-service";
import { haversineMeters, routeBetween, type RouteResult } from "../lib/routing";

const RECENTER_DISTANCE_M = 250;

interface MapComponentProps {
  center?: [number, number];
  zoom?: number;
  onLocate?: () => void;
  onMapDragStart?: () => void;
  onUserLocation?: (position: { lat: number; lng: number }) => void;
  centers?: NearbyCenter[];
  userPosition?: { lat: number; lng: number } | null;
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
      className="fixed end-4 top-1/2 -translate-y-1/2 z-[1000] w-80 max-w-[90vw] glass-sheet rounded-2xl p-4 shadow-2xl border border-border animate-slide-in-right"
      role="dialog"
      aria-live="polite"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">{desc}</p>
        </div>
        <button
          onClick={onDismiss}
          className="flex-shrink-0 p-1 text-muted-foreground hover:text-foreground transition-colors"
          aria-label={isPrompt ? t("map.permissionDismiss") : t("common.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-4 flex items-center gap-2">
        <button
          onClick={isPrompt ? onAllow : onRetry}
          className="flex-1 rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-2 text-sm font-medium text-blue-600 backdrop-blur-xl transition-colors hover:bg-blue-500/25 dark:text-blue-400"
        >
          {primaryLabel}
        </button>
        {isPrompt && (
          <button
            onClick={onDismiss}
            className="flex-1 rounded-xl border border-border bg-card/70 px-3 py-2 text-sm font-medium text-muted-foreground backdrop-blur-xl transition-colors hover:bg-accent"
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
  const [needsRecenter, setNeedsRecenter] = useState(false);
  const positionRef = useRef(position);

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

  // Smart recenter state: only recompute on moveend/zoomend, never per move frame.
  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  const updateRecenter = useCallback(() => {
    const pos = positionRef.current;
    if (!pos) {
      setNeedsRecenter(false);
      return;
    }
    setNeedsRecenter(map.distance(map.getCenter(), [pos.lat, pos.lng]) > RECENTER_DISTANCE_M);
  }, [map]);

  useEffect(() => {
    map.on("moveend", updateRecenter);
    map.on("zoomend", updateRecenter);
    return () => {
      map.off("moveend", updateRecenter);
      map.off("zoomend", updateRecenter);
    };
  }, [map, updateRecenter]);

  useEffect(() => {
    if (!position) {
      setNeedsRecenter(false);
      return;
    }
    setNeedsRecenter(map.distance(map.getCenter(), [position.lat, position.lng]) > RECENTER_DISTANCE_M);
  }, [map, position, hydrated]);

  const handleRecenter = useCallback(() => {
    if (!position) return;
    // Reuse the focus-flight path so the focus guard and fly timing stay intact.
    setFocusNonce((current) => current + 1);
  }, [position, setFocusNonce]);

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
        <SmoothLiveMarker position={position} icon={icon} />
      )}

      {position && (
        <Circle
          center={[position.lat, position.lng]}
          radius={position.accuracy ?? 0}
          pathOptions={{ color: "#3b82f6", fillColor: "#3b82f6", fillOpacity: 0.12 }}
        />
      )}

      {/* Map controls: floating glass cluster, smart recenter, live follow, status */}
            <div className="absolute top-20 end-4 z-[1000] flex flex-col items-end gap-2">
              <div className="flex items-center gap-0.5 rounded-2xl border border-border bg-card/80 p-1 shadow-xl backdrop-blur-xl">
                <button
                  onClick={() => map.zoomOut()}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent interactive-scale"
                  title={t("common.zoomOut")}
                  aria-label={t("common.zoomOut")}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  onClick={() => map.zoomIn()}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent interactive-scale"
                  title={t("common.zoomIn")}
                  aria-label={t("common.zoomIn")}
                >
                  <Plus className="h-4 w-4" />
                </button>
                <div className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={status === "loading"}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 interactive-scale"
                  title={t("map.updateLocation")}
                  aria-label={t("map.updateLocation")}
                >
                  <RotateCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRecenter}
                  disabled={!position}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-full transition-all disabled:cursor-not-allowed disabled:opacity-50 interactive-scale ${
                    needsRecenter
                      ? "bg-blue-500/15 text-blue-600 ring-2 ring-blue-500/40 dark:text-blue-400"
                      : "text-foreground hover:bg-accent"
                  }`}
                  title={t("common.recenter")}
                  aria-label={t("map.myLocation")}
                >
                  <Navigation className="h-4 w-4" />
                  {needsRecenter && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-blue-500" />}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setTracking(!tracking)}
                disabled={permission !== "granted"}
                className={`flex h-10 w-10 items-center justify-center rounded-full border shadow-lg backdrop-blur-md transition-all interactive-scale ${
                  tracking
                    ? "border-blue-500/40 bg-blue-500/15 text-blue-600 dark:text-blue-400"
                    : permission === "granted"
                      ? "border-border bg-card/80 text-foreground hover:bg-accent"
                      : "border-border bg-card/50 text-muted-foreground cursor-not-allowed"
                }`}
                title={tracking ? t("map.liveFollowStop") : t("map.liveFollow")}
                aria-label={tracking ? t("map.liveFollowStop") : t("map.liveFollow")}
              >
                <Radar className="h-4 w-4" />
              </button>

              {statusContent && (
                <div
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold backdrop-blur-xl ${
                    status === "error" || status === "denied"
                      ? "border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-400"
                      : status === "loading"
                        ? "border-border bg-card/80 text-muted-foreground"
                        : tracking
                          ? "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400"
                          : "border-border bg-card/80 text-muted-foreground"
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

/**
 * Live location dot that glides between GPS fixes via requestAnimationFrame
 * instead of jumping, and rotates by heading. Renders a declarative react-leaflet
 * Marker (popup preserved) with a memoized icon so only the position updates per frame.
 */
function SmoothLiveMarker({
  position,
  icon,
}: {
  position: { lat: number; lng: number };
  icon: L.DivIcon;
}) {
  const { t } = useLanguage();
  const [display, setDisplay] = useState(position);
  const displayRef = useRef(position);
  const targetRef = useRef(position);
  const rafRef = useRef<number | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    targetRef.current = position;
    if (runningRef.current) return;
    runningRef.current = true;
    const step = () => {
      const target = targetRef.current;
      const cur = displayRef.current;
      const dLat = target.lat - cur.lat;
      const dLng = target.lng - cur.lng;
      if (Math.hypot(dLat, dLng) < 1e-6) {
        displayRef.current = target;
        setDisplay(target);
        runningRef.current = false;
        return;
      }
      const k = 0.25;
      const next = { lat: cur.lat + dLat * k, lng: cur.lng + dLng * k };
      displayRef.current = next;
      setDisplay(next);
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      runningRef.current = false;
    };
  }, [position]);

  return (
    <Marker position={[display.lat, display.lng]} icon={icon}>
      <Popup>{t("map.myLocation")}</Popup>
    </Marker>
  );
}

/**
 * Draws the OSRM route (casing + colored line) or a dashed direct-line fallback,
 * refetches on destination/origin changes (skipping small GPS jitter), and fits
 * the route bounds when an explicit fit token changes — never yanking the view
 * over a user drag/zoom or an in-flight focus flight.
 */
function RouteLayer({
  from,
  to,
  route,
  onRouteChange,
  fitToken,
  fitPaddingBottom = 220,
  theme,
}: {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  route: RouteResult | null;
  onRouteChange: (route: RouteResult | null) => void;
  fitToken: number;
  fitPaddingBottom?: number;
  theme: "light" | "dark";
}) {
  const map = useMap();
  const lastToRef = useRef<{ lat: number; lng: number } | null>(null);
  const lastFromRef = useRef<{ lat: number; lng: number } | null>(null);
  const isMovingRef = useRef(false);
  const lastFitToken = useRef(-1);
  // High-contrast casing under the blue line: dark casing on light basemaps,
  // light casing on dark basemaps so the route reads cleanly in both themes.
  const casingColor = theme === "dark" ? "rgba(248,250,252,0.5)" : "rgba(15,23,42,0.40)";

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const toChanged =
      lastToRef.current === null || lastToRef.current.lat !== to.lat || lastToRef.current.lng !== to.lng;
    const fromMoved = lastFromRef.current === null || haversineMeters(lastFromRef.current, from) > 300;
    if (toChanged || fromMoved) {
      lastToRef.current = to;
      lastFromRef.current = from;
      if (toChanged) onRouteChange(null);
      routeBetween(from, to, { signal: controller.signal }).then((res) => {
        if (active) onRouteChange(res);
      });
    }
    return () => {
      active = false;
      controller.abort();
    };
  }, [from, to, onRouteChange]);

  // Track any map movement (user drag/zoom OR programmatic flyTo/Recenter) so
  // fitBounds never yanks the view away from an explicit user flight.
  useEffect(() => {
    const onMoveStart = () => { isMovingRef.current = true; };
    const onMoveEnd = () => { isMovingRef.current = false; };
    map.on("movestart", onMoveStart);
    map.on("moveend", onMoveEnd);
    map.on("zoomstart", onMoveStart);
    map.on("zoomend", onMoveEnd);
    return () => {
      map.off("movestart", onMoveStart);
      map.off("moveend", onMoveEnd);
      map.off("zoomstart", onMoveStart);
      map.off("zoomend", onMoveEnd);
    };
  }, [map]);

  useEffect(() => {
    if (!route) return;
    if (fitToken === lastFitToken.current) return;
    lastFitToken.current = fitToken;
    // Don't override an in-flight programmatic flyTo / Recenter (or an active
    // user drag/zoom) — only fit when the map is stationary.
    if (isMovingRef.current) return;
    map.fitBounds(route.coordinates as [number, number][], {
      paddingTopLeft: [24, 24],
      paddingBottomRight: [24, fitPaddingBottom],
      maxZoom: 18,
    });
  }, [fitToken, route, map, fitPaddingBottom]);

  const positions: [number, number][] =
    route && route.coordinates.length > 1 ? route.coordinates : [[from.lat, from.lng], [to.lat, to.lng]];
  const dashed = !route;

  return (
    <>
      <Polyline
        positions={positions}
        pathOptions={{
          color: casingColor,
          weight: 12,
          opacity: 0.55,
          lineCap: "round",
          lineJoin: "round",
          ...(dashed ? { dashArray: "10 10" } : {}),
        }}
      />
      <Polyline
        positions={positions}
        pathOptions={{
          color: "#2563eb",
          weight: 6,
          opacity: 0.95,
          lineCap: "round",
          lineJoin: "round",
          ...(dashed ? { dashArray: "10 10" } : {}),
        }}
      />
    </>
  );
}

/** Floating distance/ETA card with fit + clear actions. */
function RouteBadge({
  route,
  from,
  to,
  onClear,
  onFit,
}: {
  route: RouteResult | null;
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  onClear: () => void;
  onFit: () => void;
}) {
  const { t } = useLanguage();
  const distanceMeters = route ? route.distanceMeters : haversineMeters(from, to);
  const etaSeconds = route ? route.durationSeconds : null;
  return (
    <div className="absolute top-4 start-1/2 z-[1000] w-max max-w-[90vw] -translate-x-1/2 rounded-2xl border border-border bg-card/90 px-4 py-2.5 text-center shadow-2xl backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
        <span className="font-semibold text-foreground">
          {t("map.routeDistance", { distance: (distanceMeters / 1000).toFixed(1), unit: t("common.km") })}
        </span>
        {etaSeconds !== null ? (
          <span className="text-muted-foreground">
            · {t("map.routeEta", { eta: String(Math.max(1, Math.round(etaSeconds / 60))), unit: t("map.minutes") })}
          </span>
        ) : (
          <span className="text-amber-600 dark:text-amber-400">{t("map.routeUnavailable")}</span>
        )}
      </div>
      <div className="mt-2 flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={onFit}
          className="rounded-xl border border-border bg-card/70 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent interactive-scale"
        >
          {t("map.fitRoute")}
        </button>
        <button
          type="button"
          onClick={onClear}
          className="rounded-xl border border-blue-500/40 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 transition-colors hover:bg-blue-500/25 interactive-scale"
        >
          {t("map.clearRoute")}
        </button>
      </div>
    </div>
  );
}

export function MapComponent({
  center = [31.2001, 29.9187],
    zoom = 12,
  onLocate,
  onMapDragStart,
  onUserLocation,
  centers = [],
  userPosition = null,
  }: MapComponentProps) {
    const { t } = useLanguage();
    const { resolvedTheme } = useTheme();
    const [destination, setDestination] = useState<NearbyCenter | null>(null);
    const [route, setRoute] = useState<RouteResult | null>(null);
    const [fitToken, setFitToken] = useState(0);

    const from = userPosition ?? { lat: center[0], lng: center[1] };
    const to = destination ? { lat: destination.latitude, lng: destination.longitude } : from;
    const routeEnabled = Boolean(userPosition && destination);

    const selectDestination = (target: NearbyCenter) => {
      setDestination(target);
      setRoute(null);
      setFitToken((token) => token + 1);
    };

    const clearRoute = () => {
      setDestination(null);
      setRoute(null);
    };

    return (
    <div className="w-full h-full relative z-0">
      <MapContainer
        center={center}
        zoom={zoom}
        {...MAP_MOTION_OPTIONS}
        preferCanvas
        scrollWheelZoom={true}
        doubleClickZoom={true}
        touchZoom={true}
        style={{ width: "100%", height: "100%", background: resolvedTheme === "dark" ? "#14171d" : "#f8fafc" }}
        zoomControl={false}
      >
        <MapTiles />
        <LocationMarker onLocate={onLocate} onMapDragStart={onMapDragStart} onUserLocation={onUserLocation} />
        {routeEnabled && (
          <RouteLayer
            from={from}
            to={to}
            route={route}
            onRouteChange={setRoute}
            fitToken={fitToken}
            theme={resolvedTheme === "dark" ? "dark" : "light"}
          />
        )}
        {centers.map((serviceCenter) => (
          <Marker
            key={serviceCenter.id}
            position={[serviceCenter.latitude, serviceCenter.longitude]}
            icon={
              destination?.id === serviceCenter.id
                ? L.divIcon({
                    className: "map-center-destination",
                    html: '<span style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:50%;background:#2563eb;color:#fff;font-size:18px;box-shadow:0 0 0 6px rgba(37,99,235,0.25)">★</span>',
                    iconSize: [34, 34],
                    iconAnchor: [17, 17],
                  })
                : createCenterIcon()
            }
          >
            <Popup>
              <div className="min-w-40 space-y-2">
                <strong>{serviceCenter.name}</strong>
                <p className="text-xs opacity-70">{serviceCenter.service_type}</p>
                <p className="text-xs">
                  {t("map.centerPopupStatus", {
                    distance: serviceCenter.distance_km.toFixed(1),
                    unit: t("common.km"),
                    status: serviceCenter.open_now ? t("common.openNow") : t("common.closed"),
                  })}
                </p>
                <button
                  type="button"
                  onClick={() => selectDestination(serviceCenter)}
                  className={`w-full rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors interactive-scale ${
                    destination?.id === serviceCenter.id
                      ? "bg-blue-600 text-white hover:bg-blue-700"
                      : "border border-border bg-card text-foreground hover:bg-accent"
                  }`}
                >
                  {t("map.routeToCenter", { name: serviceCenter.name })}
                </button>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
      {routeEnabled && (
        <RouteBadge
          route={route}
          from={from}
          to={to}
          onFit={() => setFitToken((token) => token + 1)}
          onClear={clearRoute}
        />
      )}
    </div>
  );
}
