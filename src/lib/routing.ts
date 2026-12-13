/**
 * OSRM road routing helper.
 *
 * Resolves a real street route between two coordinates (falling back to a
 * straight line on failure) so the map can draw a routable path, distance and
 * ETA. The server is configurable via VITE_OSRM_URL (defaults to the public
 * OSRM demo server). Never throws: on any failure (offline, 4xx/5xx, timeout,
 * bad payload) it returns null so callers can fall back to a direct line.
 */

import {
  cachedFetch,
  HttpStatusError,
  ROUTE_COORD_DECIMALS,
  ROUTE_CACHE_TTL_MS,
  resolveGeoApiBase,
  routeCacheKey,
  roundCoord,
} from "./geo-cache";

export interface RouteResult {
  distanceMeters: number;
  durationSeconds: number;
  /** Leaflet-style [lat, lng] pairs along the road. */
  coordinates: [number, number][];
  /** true when the service was unreachable and the caller should draw a direct line */
  fallback: boolean;
}

export type RouteStatus = "idle" | "loading" | "ready" | "error";

export interface RouteState {
  status: RouteStatus;
  route: RouteResult | null;
}

export interface RoutePair {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
}

/** Ignore sub-300m endpoint jitter so GPS noise doesn't hammer OSRM. */
export const ROUTE_ENDPOINT_MOVE_METER_THRESHOLD = 300;

/** Per-request ceiling; callers also abort stale requests via AbortController. */
export const ROUTE_REQUEST_TIMEOUT_MS = 8000;

export function idleRouteState(): RouteState {
  return { status: "idle", route: null };
}

export function loadingRouteState(): RouteState {
  return { status: "loading", route: null };
}

export function readyRouteState(route: RouteResult): RouteState {
  return { status: "ready", route };
}

export function errorRouteState(): RouteState {
  return { status: "error", route: null };
}

/**
 * A refetch is required for a new destination, or when the origin has moved
 * meaningfully (a new fix, not GPS jitter). Small origin changes keep the
 * existing route so live tracking doesn't refetch on every fix.
 */
export function shouldFetchRoute(
  previous: RoutePair | null,
  next: RoutePair,
  thresholdMeters: number = ROUTE_ENDPOINT_MOVE_METER_THRESHOLD,
): boolean {
  if (!previous) return true;
  if (previous.to.lat !== next.to.lat || previous.to.lng !== next.to.lng) return true;
  return haversineMeters(previous.from, next.from) > thresholdMeters;
}

const DEFAULT_ENDPOINT = "https://router.project-osrm.org";

export function resolveOsrmEndpoint(): string {
  const configured = (import.meta.env as unknown as Record<string, string | undefined>).VITE_OSRM_URL;
  return configured && configured.trim() ? configured.trim().replace(/\/+$/, "") : DEFAULT_ENDPOINT;
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export async function routeBetween(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<RouteResult | null> {
  if (
    !Number.isFinite(from.lat) ||
    !Number.isFinite(from.lng) ||
    !Number.isFinite(to.lat) ||
    !Number.isFinite(to.lng) ||
    Math.abs(from.lat) > 90 ||
    Math.abs(from.lng) > 180 ||
    Math.abs(to.lat) > 90 ||
    Math.abs(to.lng) > 180
  ) {
    return null;
  }

  const base = resolveGeoApiBase("routing", resolveOsrmEndpoint());
  const key = routeCacheKey(from.lat, from.lng, to.lat, to.lng, base);
  const fLat = roundCoord(from.lat, ROUTE_COORD_DECIMALS);
  const fLng = roundCoord(from.lng, ROUTE_COORD_DECIMALS);
  const tLat = roundCoord(to.lat, ROUTE_COORD_DECIMALS);
  const tLng = roundCoord(to.lng, ROUTE_COORD_DECIMALS);

  return cachedFetch<RouteResult>(key, {
    ttlMs: ROUTE_CACHE_TTL_MS,
    signal: options.signal,
    fetchFn: async (signal) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? ROUTE_REQUEST_TIMEOUT_MS);
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener("abort", onExternalAbort, { once: true });

      try {
        const url =
          `${base}/route/v1/driving/${fLng},${fLat};${tLng},${tLat}` +
          `?overview=full&geometries=geojson&steps=false`;
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });

        // Backpressure (429/5xx) -> the cache applies a cooldown and serves stale data.
        if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
          throw new HttpStatusError(response.status);
        }
        if (!response.ok) return null; // other 4xx: no route, no cooldown

        const data = (await response.json()) as {
          routes?: Array<{
            distance?: number;
            duration?: number;
            geometry?: { coordinates?: Array<[number, number]> };
          }>;
        };
        const route = data.routes?.[0];
        const coordinates = route?.geometry?.coordinates;
        if (
          !coordinates ||
          coordinates.length < 2 ||
          typeof route?.distance !== "number" ||
          !Number.isFinite(route.distance) ||
          typeof route?.duration !== "number" ||
          !Number.isFinite(route.duration)
        ) {
          return null;
        }
        // OSRM geojson is [lng, lat]; Leaflet wants [lat, lng].
        return {
          distanceMeters: route.distance,
          durationSeconds: route.duration,
          coordinates: coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
          fallback: false,
        };
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onExternalAbort);
      }
    },
  });
}