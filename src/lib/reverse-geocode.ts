/**
 * Reverse geocoding helper.
 *
 * Resolves a lat/lng pair to a human-readable street/area/city label. The
 * endpoint is configurable via VITE_REVERSE_GEOCODE_URL (defaults to the public
 * Nominatim service). Never throws: on any failure (offline, rate-limit/429,
 * timeout, bad payload) it returns null so callers can fall back to coordinates.
 */

const DEFAULT_ENDPOINT = "https://nominatim.openstreetmap.org/reverse";

function resolveEndpoint(): string {
  const configured = (import.meta.env as unknown as Record<string, string | undefined>).VITE_REVERSE_GEOCODE_URL;
  return configured && configured.trim() ? configured.trim() : DEFAULT_ENDPOINT;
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

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 5000);
  const onExternalAbort = () => controller.abort();
  options.signal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const params = new URLSearchParams({
      format: "jsonv2",
      lat: String(lat),
      lon: String(lng),
      addressdetails: "1",
    });
    if (options.language) params.set("accept-language", options.language);

    const response = await fetch(`${resolveEndpoint()}?${params.toString()}`, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (!response.ok) return null;
    return buildAddress(await response.json());
  } catch {
    // Aborted (stale/timeout) or network/parse failure -> caller falls back.
    return null;
  } finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener("abort", onExternalAbort);
  }
}

export { formatCoords };
