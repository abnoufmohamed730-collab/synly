/**
 * Reverse geocoding helper.
 *
 * Resolves a lat/lng pair to a human-readable street/area/city label. The
 * endpoint is configurable via VITE_REVERSE_GEOCODE_URL (defaults to the public
 * Nominatim service). Never throws: on any failure (offline, rate-limit/429,
 * timeout, bad payload) it returns null so callers can fall back to coordinates.
 */

import {
  cachedFetch,
  HttpStatusError,
  REVERSE_GEOCODE_COORD_DECIMALS,
  REVERSE_GEOCODE_CACHE_TTL_MS,
  resolveEdgeBase,
  reverseGeocodeCacheKey,
  roundCoord,
} from "./geo-cache";

const GEOCODE_DEFAULT_ORIGIN = "https://nominatim.openstreetmap.org";

interface GeocodeTarget {
  /** endpoint identity, used as part of the cache key */
  base: string;
  /** builds the full reverse-geocoding URL for a query string (including "?") */
  url: (query: string) => string;
}

function geocodeTarget(): GeocodeTarget {
  const edge = resolveEdgeBase();
  if (edge) {
    return { base: `${edge}/geocode`, url: (query) => `${edge}/geocode/reverse${query}` };
  }
  const configured = (import.meta.env as unknown as Record<string, string | undefined>).VITE_REVERSE_GEOCODE_URL;
  if (configured && configured.trim()) {
    const full = configured.trim();
    return { base: full, url: (query) => `${full}${query}` }; // full endpoint (original contract)
  }
  return { base: GEOCODE_DEFAULT_ORIGIN, url: (query) => `${GEOCODE_DEFAULT_ORIGIN}/reverse${query}` };
}

function formatCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function buildAddress(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  const address = (record.address ?? {}) as Record<string, unknown>;

  const pick = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = address[key];
      if (typeof value === "string" && value.trim() !== "") return value.trim();
    }
    return null;
  };

  const parts = [
    pick("road", "pedestrian", "primary", "secondary", "tertiary"),
    pick("suburb", "neighbourhood", "town", "village", "city", "municipality"),
    pick("state", "province"),
  ].filter((part): part is string => part !== null);

  if (parts.length > 0) return parts.join(", ");

  const display = record.display_name;
  if (typeof display === "string" && display.trim() !== "") return display.trim();
  return null;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  options: { signal?: AbortSignal; timeoutMs?: number; language?: string } = {},
): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }

  const { base, url } = geocodeTarget();
  const key = reverseGeocodeCacheKey(lat, lng, base, options.language);
  const rLat = roundCoord(lat, REVERSE_GEOCODE_COORD_DECIMALS);
  const rLng = roundCoord(lng, REVERSE_GEOCODE_COORD_DECIMALS);

  return cachedFetch<string>(key, {
    ttlMs: REVERSE_GEOCODE_CACHE_TTL_MS,
    signal: options.signal,
    fetchFn: async (signal) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
      const onExternalAbort = () => controller.abort();
      signal?.addEventListener("abort", onExternalAbort, { once: true });

      try {
        const params = new URLSearchParams({
          format: "jsonv2",
          lat: String(rLat),
          lon: String(rLng),
          addressdetails: "1",
        });
        if (options.language) params.set("accept-language", options.language);

        const response = await fetch(url(`?${params.toString()}`), {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });

        // Backpressure (429/5xx) -> the cache applies a cooldown and serves stale data.
        if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
          throw new HttpStatusError(response.status);
        }
        if (!response.ok) return null;
        return buildAddress(await response.json());
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", onExternalAbort);
      }
    },
  });
}

export { formatCoords };
