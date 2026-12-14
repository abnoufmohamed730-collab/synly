/* eslint-disable react-hooks/exhaustive-deps -- Map integration: route/fit effects intentionally key on primitive coords and refs (see inline notes) to avoid per-render refetch; the memoized route feature is keyed by positionsKey. */
import { useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import * as maplibregl from "maplibre-gl";
import type { Map as MLMap } from "maplibre-gl";
import { Locate, Navigation, Radio } from "lucide-react";
import { useLanguage } from "../../context/language-context-instance";
import { MapLibreMap } from "../MapLibreMap";
import { useMapLibre } from "../MapLibreContext";
import { SmoothMovingMarker } from "../SmoothMovingMarker";
import {
  errorRouteState,
  idleRouteState,
  loadingRouteState,
  readyRouteState,
  routeBetween,
  ROUTE_REQUEST_TIMEOUT_MS,
  shouldFetchRoute,
  type RouteState,
} from "../../lib/routing";
import { formatDistance, formatEtaMinutes, formatFreshness } from "../../lib/live-tracking-logic";
import { freshness as dataFreshness } from "../../lib/live-order";
import { liveSyncBannerLabel, resolveLiveSyncBanner } from "../../lib/live-freshness";
import type { LiveSyncStatus } from "../../lib/live-sync";

/**
 * Gate source/layer creation until the style is loaded, and re-apply after a
 * theme-driven setStyle (which wipes sources/layers). Self-contained so the
 * tracking widget does not depend on other in-flight edits.
 */
function whenMapStyleReady(map: MLMap, apply: () => void): () => void {
  const applyWhenReady = () => {
    if (map.isStyleLoaded()) apply();
  };
  applyWhenReady();
  map.on("style.load", applyWhenReady);
  return () => map.off("style.load", applyWhenReady);
}

/** maplibregl v6 typings omit Marker/Popup exports; narrow structural types keep this `any`-free. */
interface MLMarkerInstance {
  setLngLat(coordinates: [number, number]): MLMarkerInstance;
  addTo(map: MLMap): MLMarkerInstance;
  remove(): void;
  setPopup(popup: unknown): MLMarkerInstance;
  togglePopup(): void;
}
type MLMarker = new (options: { element: HTMLElement; anchor?: "center" | "bottom" }) => MLMarkerInstance;

interface MLPopupInstance {
  setDOMContent(node: Node): MLPopupInstance;
  setLngLat(coordinates: [number, number]): MLPopupInstance;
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

const ML = maplibregl as unknown as { Marker: MLMarker; Popup: MLPopup };

export interface LiveCoordinates {
  lat: number;
  lng: number;
  heading?: number | null;
}

/** Destination pin with a popup (the customer's request location). */
function TrackingDestinationMarker({
  destination,
  label,
  sublabel,
}: {
  destination: LiveCoordinates;
  label: string;
  sublabel?: string;
}) {
  const map = useMapLibre();
  const { t } = useLanguage();

  useEffect(() => {
    if (!map) return;

    const el = document.createElement("div");
    el.className = "synly-tracking-destination";
    el.style.cssText =
      "width:26px;height:26px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);" +
      "background:#ef4444;border:2px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,.4);";

    const popup = new ML.Popup({ offset: 26, closeButton: true, closeOnClick: true });
    const content = document.createElement("div");
    content.className = "min-w-36 space-y-0.5 p-1";
    const title = document.createElement("p");
    title.className = "text-sm font-semibold";
    title.textContent = label;
    content.appendChild(title);
    if (sublabel) {
      const sub = document.createElement("p");
      sub.className = "text-xs opacity-70";
      sub.textContent = sublabel;
      content.appendChild(sub);
    }
    const note = document.createElement("p");
    note.className = "mt-1 text-[11px] opacity-60";
    note.textContent = t("map.youAreHere");
    content.appendChild(note);
    popup.setDOMContent(content);

    const marker = new ML.Marker({ element: el, anchor: "bottom" })
      .setLngLat([destination.lng, destination.lat])
      .addTo(map);
    marker.setPopup(popup);

    return () => marker.remove();
  }, [map, destination.lat, destination.lng, label, sublabel, t]);

  return null;
}

/** OSRM route (provider -> destination) with casing + dashed direct-line fallback. */
function TrackingRouteLayer({
  from,
  to,
  theme,
}: {
  from: LiveCoordinates;
  to: LiveCoordinates;
  theme: "light" | "dark";
}) {
  const map = useMapLibre();
  const [routeState, setRouteState] = useState<RouteState>(idleRouteState());
  const lastPairRef = useRef<{ from: LiveCoordinates; to: LiveCoordinates } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      lastPairRef.current = null;
    };
  }, []);

  useEffect(() => {
    const last = lastPairRef.current;
    const pairChanged =
      !last ||
      last.to.lat !== to.lat ||
      last.to.lng !== to.lng ||
      shouldFetchRoute(last, { from, to });
    if (!pairChanged) return;

    lastPairRef.current = { from, to };
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestId = ++requestIdRef.current;
    setRouteState(loadingRouteState());

    void routeBetween(from, to, { signal: controller.signal, timeoutMs: ROUTE_REQUEST_TIMEOUT_MS }).then((result) => {
      if (requestId !== requestIdRef.current) return;
      setRouteState(result ? readyRouteState(result) : errorRouteState());
    });
  }, [from.lat, from.lng, to.lat, to.lng]);

  const positions: [number, number][] =
    routeState.route && routeState.route.coordinates.length > 1
      ? routeState.route.coordinates
      : [[from.lat, from.lng], [to.lat, to.lng]];
  const dashed = routeState.status !== "ready";
  const casingColor = theme === "dark" ? "rgba(248,250,252,0.55)" : "rgba(15,23,42,0.45)";
  const lineColor = theme === "dark" ? "#f8fafc" : "#111111";
  const positionsKey = positions.map(([lat, lng]) => `${lat.toFixed(6)},${lng.toFixed(6)}`).join(";");

  const sourceId = "synly-track-route";
  const casingId = "synly-track-route-casing";
  const lineId = "synly-track-route-line";

  const feature = useMemo(
    () => ({
      type: "Feature" as const,
      properties: {} as Record<string, never>,
      geometry: { type: "LineString" as const, coordinates: positions.map(([lat, lng]) => [lng, lat]) },
    }),
    [positionsKey],
  );

  useEffect(() => {
    if (!map) return;

    const addLayers = () => {
      if (!map.getSource(sourceId)) map.addSource(sourceId, { type: "geojson", data: feature });
      if (!map.getLayer(casingId)) {
        map.addLayer({
          id: casingId,
          type: "line",
          source: sourceId,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": casingColor,
            "line-width": 9,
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
            "line-width": 5,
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
    source?.setData(feature);
  }, [map, positionsKey]);

  return null;
}

/**
 * Fits the camera to the provider + destination once (and on explicit recenter),
 * never on every provider update — live movement doesn't yank the view while a
 * manual pan is respected until the user hits Recenter.
 */
function MapFitController({
  fitNonce,
  providerRef,
  destinationRef,
}: {
  fitNonce: number;
  providerRef: MutableRefObject<LiveCoordinates | null>;
  destinationRef: MutableRefObject<LiveCoordinates | null>;
}) {
  const map = useMapLibre();

  useEffect(() => {
    if (!map) return;
    const provider = providerRef.current;
    const destination = destinationRef.current;
    if (!provider && !destination) return;

    const positions: [number, number][] = [];
    if (provider) positions.push([provider.lng, provider.lat]);
    if (destination) positions.push([destination.lng, destination.lat]);

    if (positions.length === 1) {
      map.flyTo({ center: positions[0], zoom: 16, duration: 600 });
      return;
    }
    map.fitBounds(positions as Parameters<MLMap["fitBounds"]>[0], {
      padding: { top: 140, bottom: 240, left: 48, right: 48 },
      maxZoom: 18,
      duration: 700,
    });
  }, [map, fitNonce]);

  return null;
}

export interface LiveTrackingMapProps {
  provider: LiveCoordinates | null;
  destination: LiveCoordinates;
  etaMinutes: number | null;
  remainingMeters: number | null;
  freshnessIso: string | null;
  theme: "light" | "dark";
  /** Increment to refit the camera (e.g. after the user clicks Recenter). */
  recenterNonce: number;
  /** Pre-formatted bilingual delay reason (if the latest stage has one). */
  delayedLabel?: string | null;
  /** Realtime connection state; defaults to live when the caller manages its own sync. */
  syncStatus?: LiveSyncStatus;
  onRecenter?: () => void;
}

/** Floating ETA / freshness card + recenter, rendered over the map. */
function TrackingOverlay({
  provider,
  etaMinutes,
  remainingMeters,
  freshnessIso,
  delayedLabel,
  theme,
  syncStatus,
  onRecenter,
}: {
  provider: LiveCoordinates | null;
  etaMinutes: number | null;
  remainingMeters: number | null;
  freshnessIso: string | null;
  delayedLabel: string | null;
  theme: "light" | "dark";
  syncStatus: LiveSyncStatus;
  onRecenter: () => void;
}) {
  const { t, lang } = useLanguage();
  const distance = remainingMeters !== null && Number.isFinite(remainingMeters) ? formatDistance(remainingMeters, lang) : null;
  const eta = formatEtaMinutes(etaMinutes ?? 0, lang);
  const freshness = formatFreshness(freshnessIso ?? undefined, Date.now(), lang);
  const banner = resolveLiveSyncBanner({
    syncStatus,
    freshness: dataFreshness(freshnessIso, Date.now()),
    hasData: true,
    initialLoading: false,
  });

  return (
    <div className="pointer-events-none absolute inset-0 z-[1000]">
      <div
        role="status"
        aria-live="polite"
        className={`pointer-events-auto absolute start-1/2 top-4 w-max max-w-[92vw] -translate-x-1/2 rounded-2xl border border-border bg-card/90 px-4 py-2.5 text-center shadow-2xl backdrop-blur-xl ${
          theme === "dark" ? "map-dark" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
          {provider ? (
            <>
              <span className="flex items-center gap-1 font-semibold text-foreground">
                <Radio className="h-3.5 w-3.5 text-blue-500" />
                {t("map.remaining", { distance: distance?.value ?? "0", unit: distance?.unit ?? "" })}
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="font-semibold text-foreground">
                {t("map.eta", { eta: eta.value, unit: eta.unit })}
              </span>
            </>
          ) : (
            <span className="font-medium text-muted-foreground">{t("map.waitingCourier")}</span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-1">
            <Navigation className="h-3 w-3" />
            {freshness}
          </span>
          {banner !== "live" && (
            <span
              className={`font-medium ${
                banner === "offline" || banner === "outdated"
                  ? "text-red-600 dark:text-red-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              · {liveSyncBannerLabel(banner, lang)}
            </span>
          )}
          {delayedLabel && (
            <span className="font-medium text-amber-600 dark:text-amber-400">· {t("map.delayed", { reason: delayedLabel })}</span>
          )}
        </div>
        <div className="mt-2 flex items-center justify-center">
          <button
            type="button"
            onClick={onRecenter}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border border-border bg-card/80 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent interactive-scale"
          >
            <Locate className="h-3.5 w-3.5" />
            {t("map.recenter")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function LiveTrackingMap({
  provider,
  destination,
  etaMinutes,
  remainingMeters,
  freshnessIso,
  theme,
  recenterNonce,
  delayedLabel,
  syncStatus = "live",
  onRecenter,
}: LiveTrackingMapProps) {
  const { t, lang } = useLanguage();
  const providerRef = useRef<LiveCoordinates | null>(provider);
  const destinationRef = useRef<LiveCoordinates | null>(destination);
  providerRef.current = provider;
  destinationRef.current = destination;

  const initialCenter: [number, number] = provider
    ? [provider.lat, provider.lng]
    : [destination.lat, destination.lng];

  const distance = remainingMeters !== null && Number.isFinite(remainingMeters) ? formatDistance(remainingMeters, lang) : null;
  const eta = formatEtaMinutes(etaMinutes ?? 0, lang);
  const summary = provider
    ? `${t("map.remaining", { distance: distance?.value ?? "0", unit: distance?.unit ?? "" })} ${t("map.eta", { eta: eta.value, unit: eta.unit })}`
    : t("map.waitingCourier");

  return (
    <div className="relative h-full w-full">
      <MapLibreMap center={initialCenter} zoom={15} theme={theme} className="h-full w-full" scrollWheelZoom>
        {provider && (
          <SmoothMovingMarker
            position={{ lat: provider.lat, lng: provider.lng }}
            heading={provider.heading ?? undefined}
            label={t("map.courier")}
          />
        )}
        <TrackingDestinationMarker destination={destination} label={t("map.destination")} sublabel={t("map.youAreHere")} />
        <TrackingRouteLayer from={provider ?? destination} to={destination} theme={theme} />
        <MapFitController fitNonce={recenterNonce} providerRef={providerRef} destinationRef={destinationRef} />
      </MapLibreMap>

      <TrackingOverlay
        provider={provider}
        etaMinutes={etaMinutes}
        remainingMeters={remainingMeters}
        freshnessIso={freshnessIso}
        delayedLabel={delayedLabel ?? null}
        theme={theme}
        syncStatus={syncStatus}
        onRecenter={onRecenter ?? (() => {})}
      />

      <p className="sr-only" role="status" aria-live="polite">
        {summary}
      </p>
    </div>
  );
}
