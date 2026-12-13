import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MapMovementEvent } from "maplibre-gl";
import { createPortal } from "react-dom";
import { useTheme } from "next-themes";
import { Navigation, Radar, AlertCircle, Plus, Minus, X, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../context/language-context-instance";
import { LOCATION_ZOOM } from "../lib/location";
import {
  FOCUS_FLIGHT_DURATION_MS,
  FLY_TO_DURATION,
  flyToCinematicFocus,
} from "../lib/map-motion";
import { useGeolocation } from "../hooks/use-geolocation";
import { MapLibreMap } from "./MapLibreMap";
import { useMapLibre, whenMapStyleReady } from "./MapLibreContext";
import { SmoothMovingMarker } from "./SmoothMovingMarker";
import { AccuracyCircle, CenterMarker } from "./MapOverlays";
import {
  errorRouteState,
  idleRouteState,
  loadingRouteState,
  readyRouteState,
  routeBetween,
  ROUTE_REQUEST_TIMEOUT_MS,
  shouldFetchRoute,
  type RouteState,
} from "../lib/routing";
import { formatRouteDistance, formatRouteEta } from "../lib/route-format";
import type { LocationRequestResult } from "../lib/location";
import type { NearbyCenter } from "../services/request-service";
import { haversineMeters } from "../lib/routing";

const RECENTER_DISTANCE_M = 250;

interface MapComponentProps {
  center?: [number, number];
  zoom?: number;
  onLocate?: () => void;
  onMapDragStart?: () => void;
  onUserLocation?: (position: { lat: number; lng: number }) => void;
  centers?: NearbyCenter[];
  userPosition?: { lat: number; lng: number } | null;
  /**
   * Visible height of overlays anchored to the bottom of the map (e.g. the
   * page's bottom sheet). fitBounds reserves this so route endpoints are not
   * hidden behind overlays; defaults to 0 (220px minimum inset is applied).
   */
  bottomOverlayHeight?: number;
}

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
function LocationMarkerInner({
  map,
  onLocate,
  onMapDragStart,
  onUserLocation,
  onFocusNonceChange,
}: {
  map: NonNullable<ReturnType<typeof useMapLibre>>;
  onLocate?: () => void;
  onMapDragStart?: () => void;
  onUserLocation?: (position: { lat: number; lng: number }) => void;
  /** Notified when an explicit focus (Allow/refresh/Recenter) bumps the focus nonce. */
  onFocusNonceChange?: (nonce: number) => void;
}) {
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
    const focusFlightTokenRef = useRef(0);
    const focusMoveEndRef = useRef<(() => void) | null>(null);
    const [focusNonce, setFocusNonce] = useState(0);
    const [needsRecenter, setNeedsRecenter] = useState(false);
    const positionRef = useRef(position);
    const lastFocusNotificationRef = useRef<number | null>(null);

    /**
     * Stop tracking the active cinematic flight: remove its moveend listener,
     * clear its settle timer and release the follow guard. MapLibre interrupts
     * the flight itself as soon as a user gesture starts; this only clears our
     * guard so live follow cannot re-centre over the user's view.
     */
    const cancelFocusFlight = useCallback(() => {
      if (focusMoveEndRef.current !== null) {
        map.off("moveend", focusMoveEndRef.current);
        focusMoveEndRef.current = null;
      }
      focusAnimationRef.current = false;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    }, [map]);

    /**
     * Start one cinematic flight. A per-flight token keeps an interrupted or
     * replaced flight from clearing the guard/timer of the flight that replaced
     * it (e.g. a refresh arriving mid-flight).
     */
    const startFocusFlight = useCallback(
      (target: { lat: number; lng: number }) => {
        cancelFocusFlight();

        const token = ++focusFlightTokenRef.current;
        focusAnimationRef.current = true;

        const handleMoveEnd = () => {
          if (focusFlightTokenRef.current !== token) return;
          focusAnimationRef.current = false;
          if (focusTimerRef.current !== null) {
            window.clearTimeout(focusTimerRef.current);
            focusTimerRef.current = null;
          }
          if (focusMoveEndRef.current === handleMoveEnd) focusMoveEndRef.current = null;
        };

        focusMoveEndRef.current = handleMoveEnd;
        map.on("moveend", handleMoveEnd);

        // Fallback in case moveend is missed (e.g. the map is removed).
        focusTimerRef.current = window.setTimeout(() => {
          if (focusFlightTokenRef.current !== token) return;
          focusAnimationRef.current = false;
          focusTimerRef.current = null;
        }, FOCUS_FLIGHT_DURATION_MS + 200);

        flyToCinematicFocus(map, target.lat, target.lng, {
          zoom: LOCATION_ZOOM,
          duration: FOCUS_FLIGHT_DURATION_MS,
        });
      },
      [map, cancelFocusFlight],
    );

  // Report explicit focus changes (Allow/refresh/Recenter) so the route layer
  // can avoid fitting over an in-flight programmatic flyTo. The initial mount
  // is not reported; it is not a user request and must not block the first fit.
  useEffect(() => {
    if (lastFocusNotificationRef.current === null) {
      lastFocusNotificationRef.current = focusNonce;
      return;
    }
    if (lastFocusNotificationRef.current === focusNonce) return;
    lastFocusNotificationRef.current = focusNonce;
    onFocusNonceChange?.(focusNonce);
  }, [focusNonce, onFocusNonceChange]);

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
    map.panTo([position.lng, position.lat], { duration: 300 });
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
    const center = map.getCenter();
    setNeedsRecenter(
      haversineMeters({ lat: center.lat, lng: center.lng }, pos) > RECENTER_DISTANCE_M,
    );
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
    const center = map.getCenter();
    setNeedsRecenter(
      haversineMeters({ lat: center.lat, lng: center.lng }, position) > RECENTER_DISTANCE_M,
    );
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
        <SmoothMovingMarker position={position} heading={position.heading} label={t("map.myLocation")} />
      )}

      {position && <AccuracyCircle position={position} />}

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

export function LocationMarker(props: Omit<React.ComponentProps<typeof LocationMarkerInner>, "map">) {
  const map = useMapLibre();
  if (!map) return null;
  return <LocationMarkerInner map={map} {...props} />;
}

/**
 * Draws the OSRM route (casing + colored line) or a dashed direct-line fallback.
 *
 * Request lifecycle:
 * - A new destination or a real origin move (>300m) aborts any in-flight request
 *   and starts a new one with its own AbortController/request id, so a slow
 *   older response can never overwrite the current route.
 * - Sub-300m origin jitter keeps the current route and the in-flight request.
 * - Failures/timeouts resolve to an error state; the layer renders a dashed
 *   direct line so the pair is still visible.
 *
 * Fit lifecycle: a fit request is pending until the route settles (ready or
 * fallback). It then fitBounds()s with padding for the top badge and the page's
 * bottom overlay, but only when the map is stationary and no explicit focus
 * flight/Recenter/refresh has taken over since the fit was requested.
 */
function RouteLayer({
  from,
  to,
  routeState,
  onRouteChange,
  routeRequestNonce,
  fitRequestNonce,
  focusNonce,
  fitBlockedUntil,
  fitPaddingTop = 112,
  fitPaddingBottom = 240,
  theme,
}: {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  routeState: RouteState;
  onRouteChange: (state: RouteState) => void;
  routeRequestNonce: number;
  fitRequestNonce: number;
  focusNonce: number;
  fitBlockedUntil: number;
  fitPaddingTop?: number;
  fitPaddingBottom?: number;
  theme: "light" | "dark";
}) {
  const map = useMapLibre();
  const lastPairRef = useRef<{ from: { lat: number; lng: number }; to: { lat: number; lng: number }; nonce: number } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const pendingFitNonceRef = useRef(-1);
  const fittedFitNonceRef = useRef(-1);
  const lastFitFocusNonceRef = useRef<number | null>(null);
  const blockedFitNonceRef = useRef<number | null>(null);
  const userGestureRef = useRef(false);
  const isMovingRef = useRef(false);
  const fromRef = useRef(from);
  const toRef = useRef(to);
  const focusNonceRef = useRef(focusNonce);

  fromRef.current = from;
  toRef.current = to;
  focusNonceRef.current = focusNonce;

  // Abort an in-flight request when the layer unmounts (route cleared/page
  // change). Reset the cached pair so a remount (e.g. dev StrictMode's simulated
  // unmount/remount) starts a fresh request instead of skipping the fetch.
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      lastPairRef.current = null;
    };
  }, []);

  useEffect(() => {
    const currentFrom = fromRef.current;
    const currentTo = toRef.current;
    const last = lastPairRef.current;
    const pairChanged =
      last === null ||
      last.nonce !== routeRequestNonce ||
      shouldFetchRoute({ from: last.from, to: last.to }, { from: currentFrom, to: currentTo });
    if (!pairChanged) return;

    lastPairRef.current = { from: currentFrom, to: currentTo, nonce: routeRequestNonce };
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    onRouteChange(loadingRouteState());

    void routeBetween(currentFrom, currentTo, {
      signal: controller.signal,
      timeoutMs: ROUTE_REQUEST_TIMEOUT_MS,
    }).then((result) => {
      if (requestId !== requestIdRef.current) return;
      onRouteChange(result ? readyRouteState(result) : errorRouteState());
    });
  }, [routeRequestNonce, from, to, onRouteChange]);

  // Track map movement so fitBounds never yanks the view during a flight/drag.
  useEffect(() => {
    if (!map) return;
    const onMoveStart = () => {
      isMovingRef.current = true;
    };
    const onMoveEnd = () => {
      isMovingRef.current = false;
    };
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

  // A new fit request (destination selection or the Fit button) cancels the
  // "user just dragged" guard and re-arms fitting for the current focus.
  useEffect(() => {
    userGestureRef.current = false;
    lastFitFocusNonceRef.current = focusNonceRef.current;
    blockedFitNonceRef.current = null;
  }, [fitRequestNonce]);

  // MapLibre's fitBounds is a programmatic movement, not a drag; a real pan fires
  // dragstart and must win over a pending auto-fit.
  useEffect(() => {
    if (!map) return;
    const onDragStart = () => {
      userGestureRef.current = true;
    };
    map.on("dragstart", onDragStart);
    return () => {
      map.off("dragstart", onDragStart);
    };
  }, [map]);

  useEffect(() => {
    pendingFitNonceRef.current = fitRequestNonce;
  }, [fitRequestNonce]);

  useEffect(() => {
    if (!map) return;
    if (fitRequestNonce === 0) return;
    if (pendingFitNonceRef.current <= fittedFitNonceRef.current) return;
    if (routeState.status === "loading" || routeState.status === "idle") return;
    if (isMovingRef.current || userGestureRef.current) return;
    if (Date.now() < fitBlockedUntil) return;
    if (blockedFitNonceRef.current === focusNonce) return;
    // A Recenter/refresh/Allow happened after the fit request: that explicit
    // flight wins; don't auto-fit over it for this focus session.
    if (lastFitFocusNonceRef.current !== focusNonce) {
      lastFitFocusNonceRef.current = focusNonce;
      blockedFitNonceRef.current = focusNonce;
      return;
    }

    fittedFitNonceRef.current = pendingFitNonceRef.current;
    const fitPositions: [number, number][] =
      routeState.route && routeState.route.coordinates.length > 1
        ? routeState.route.coordinates
        : [[from.lat, from.lng], [to.lat, to.lng]];
    const coordinates = fitPositions.map(([lat, lng]) => [lng, lat]);
    const west = Math.min(...coordinates.map(([lng]) => lng));
    const south = Math.min(...coordinates.map(([, lat]) => lat));
    const east = Math.max(...coordinates.map(([lng]) => lng));
    const north = Math.max(...coordinates.map(([, lat]) => lat));
    map.fitBounds(
      [[west, south], [east, north]] as Parameters<
        NonNullable<ReturnType<typeof useMapLibre>>["fitBounds"]
      >[0],
      {
        padding: { top: fitPaddingTop, bottom: fitPaddingBottom, left: 24, right: 24 },
        maxZoom: 18,
        duration: FLY_TO_DURATION,
      },
    );
  }, [
    fitRequestNonce,
    routeState,
    fitBlockedUntil,
    focusNonce,
    map,
    from,
    to,
    fitPaddingTop,
    fitPaddingBottom,
  ]);

  const positions: [number, number][] =
    routeState.route && routeState.route.coordinates.length > 1
      ? routeState.route.coordinates
      : [[from.lat, from.lng], [to.lat, to.lng]];
  const dashed = routeState.status !== "ready";
  // High-contrast casing under the line: dark casing on light basemaps, light
  // casing on dark basemaps so the route reads cleanly in both themes.
  const casingColor = theme === "dark" ? "rgba(248,250,252,0.55)" : "rgba(15,23,42,0.45)";
  const lineColor = theme === "dark" ? "#f8fafc" : "#111111";
  const casingWidth = 9;
  const lineWidth = 5;
  const positionsKey = positions.map(([lat, lng]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(";");
  const positionsRef = useRef(positions);
  positionsRef.current = positions;
  const routeFeature = {
    type: "Feature" as const,
    properties: {} as Record<string, never>,
    geometry: {
      type: "LineString" as const,
      coordinates: positions.map(([lat, lng]) => [lng, lat]),
    },
  };
  const routeFeatureRef = useRef(routeFeature);
  routeFeatureRef.current = routeFeature;

  const sourceId = "synly-route";
  const casingId = "synly-route-casing";
  const lineId = "synly-route-line";

  useEffect(() => {
    if (!map) return;

    const addLayers = () => {
      if (!map.getSource(sourceId)) {
        map.addSource(sourceId, { type: "geojson", data: routeFeatureRef.current });
      }
      if (!map.getLayer(casingId)) {
        map.addLayer({
          id: casingId,
          type: "line",
          source: sourceId,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": casingColor,
            "line-width": casingWidth,
            "line-opacity": dashed ? 0.4 : 0.55,
            ...(dashed ? { "line-dasharray": [2, 2] } : {}),
          },
        });
      }
      if (!map.getLayer(lineId)) {
        map.addLayer({
          id: lineId,
          type: "line",
          source: sourceId,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": lineColor,
            "line-width": lineWidth,
            "line-opacity": dashed ? 0.85 : 0.95,
            ...(dashed ? { "line-dasharray": [2, 2] } : {}),
          },
        });
      }
    };

    const sync = whenMapStyleReady(map, addLayers);

        return () => {
          sync();
          if (map.getLayer(lineId)) map.removeLayer(lineId);
          if (map.getLayer(casingId)) map.removeLayer(casingId);
          if (map.getSource(sourceId)) map.removeSource(sourceId);
        };
      }, [map, positionsKey, dashed, casingColor, lineColor]);

  useEffect(() => {
    if (!map) return;
    const source = map.getSource(sourceId) as { setData(data: unknown): void } | undefined;
    source?.setData(routeFeatureRef.current);
  }, [map, positionsKey]);

  return null;
}


/** Floating distance/ETA card with fit + clear actions. */
function RouteBadge({
  routeState,
  from,
  to,
  onClear,
  onFit,
}: {
  routeState: RouteState;
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  onClear: () => void;
  onFit: () => void;
}) {
  const { t, lang } = useLanguage();
  const route = routeState.route;
  // Fallback displays the straight-line distance, never a fake ETA.
  const distance = formatRouteDistance(route?.distanceMeters ?? haversineMeters(from, to), lang);
  const eta = route ? formatRouteEta(route.durationSeconds, lang) : null;
  const ready = routeState.status === "ready" && route !== null && eta !== null;

  return (
    <div
      data-testid="route-badge"
      role="status"
      aria-live="polite"
      className="absolute top-4 start-1/2 z-[1000] w-max max-w-[90vw] -translate-x-1/2 rounded-2xl border border-border bg-card/90 px-4 py-2.5 text-center shadow-2xl backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
        {ready && eta ? (
          <>
            <span className="font-semibold text-foreground">
              {t("map.routeDistance", { distance: distance.value, unit: distance.unit })}
            </span>
            <span className="text-muted-foreground">
              · {t("map.routeEta", { eta: eta.value, unit: eta.unit })}
            </span>
          </>
        ) : routeState.status === "loading" ? (
          <span className="font-medium text-muted-foreground">{t("map.routeLoading")}</span>
        ) : (
          <>
            <span className="font-semibold text-foreground">
              {t("map.routeDistance", { distance: distance.value, unit: distance.unit })}
            </span>
            <span className="text-amber-600 dark:text-amber-400">· {t("map.routeUnavailable")}</span>
          </>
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
  bottomOverlayHeight = 0,
}: MapComponentProps) {
  const { resolvedTheme } = useTheme();
  const [destination, setDestination] = useState<NearbyCenter | null>(null);
  const [routeState, setRouteState] = useState<RouteState>(idleRouteState);
  const [routeRequestNonce, setRouteRequestNonce] = useState(0);
  const [fitRequestNonce, setFitRequestNonce] = useState(0);
  const [focusNonce, setFocusNonce] = useState(0);
  const [fitBlockedUntil, setFitBlockedUntil] = useState(0);

  const centerLat = center[0];
  const centerLng = center[1];
  // Memoize the pair so route requests are keyed by coordinates, not by the
  // fresh object identities React creates on every render.
  const from = useMemo<{ lat: number; lng: number }>(
    () => userPosition ?? { lat: centerLat, lng: centerLng },
    [userPosition, centerLat, centerLng],
  );
  const to = useMemo<{ lat: number; lng: number }>(
    () => (destination ? { lat: destination.latitude, lng: destination.longitude } : from),
    [destination, from],
  );
  const routeEnabled = Boolean(userPosition && destination);
  // Keep the route above the page's bottom sheet/expand pill when fitting.
  const fitPaddingBottom = Math.max(220, bottomOverlayHeight + 24);

  const handleFocusNonceChange = useCallback((nonce: number) => {
    if (nonce === 0) return;
    setFocusNonce(nonce);
    // An explicit focus flight (Allow/refresh/Recenter) wins over an automatic
    // bounds fit for the flight duration plus a settle margin.
    setFitBlockedUntil(Date.now() + (FLY_TO_DURATION + 0.5) * 1000);
  }, []);

  const selectDestination = useCallback((target: NearbyCenter) => {
    setDestination(target);
    setRouteState(loadingRouteState());
    setRouteRequestNonce((nonce) => nonce + 1);
    setFitRequestNonce((nonce) => nonce + 1);
  }, []);

  const clearRoute = () => {
    setDestination(null);
    setRouteState(idleRouteState());
  };

  const handleFitRoute = useCallback(() => {
    // An explicit Fit always wins over a recent focus/recenter block.
    setFitBlockedUntil(0);
    setFitRequestNonce((nonce) => nonce + 1);
  }, []);

  // When a pair becomes active because location arrives (or a destination is
  // chosen while location was still pending), fit once the route settles. The
  // focus block above still protects an explicit in-flight flight.
  const wasRouteEnabledRef = useRef(false);
  useEffect(() => {
    if (routeEnabled && !wasRouteEnabledRef.current) {
      setFitRequestNonce((nonce) => nonce + 1);
    }
    wasRouteEnabledRef.current = routeEnabled;
  }, [routeEnabled]);

  return (
    <div className={`w-full h-full relative z-0 ${resolvedTheme === "dark" ? "map-dark" : ""}`}>
      <MapLibreMap
        center={center}
        zoom={zoom}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
      >
        <LocationMarker
          onLocate={onLocate}
          onMapDragStart={onMapDragStart}
          onUserLocation={onUserLocation}
          onFocusNonceChange={handleFocusNonceChange}
        />
        {routeEnabled && (
          <RouteLayer
            from={from}
            to={to}
            routeState={routeState}
            onRouteChange={setRouteState}
            routeRequestNonce={routeRequestNonce}
            fitRequestNonce={fitRequestNonce}
            focusNonce={focusNonce}
            fitBlockedUntil={fitBlockedUntil}
            fitPaddingTop={112}
            fitPaddingBottom={fitPaddingBottom}
            theme={resolvedTheme === "dark" ? "dark" : "light"}
          />
        )}
        {centers.map((serviceCenter) => (
          <CenterMarker
            key={serviceCenter.id}
            center={serviceCenter}
            destinationId={destination?.id ?? null}
            onSelect={selectDestination}
          />
        ))}
      </MapLibreMap>
      {routeEnabled && (
        <RouteBadge
          routeState={routeState}
          from={from}
          to={to}
          onFit={handleFitRoute}
          onClear={clearRoute}
        />
      )}
    </div>
  );
}
