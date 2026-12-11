import { useEffect, useState } from "react";
import { reverseGeocode, formatCoords } from "../lib/reverse-geocode";

/** Debounce before hitting the network so panning doesn't fire per-event. */
const DEBOUNCE_MS = 400;

/**
 * Resolves an address for lat/lng with a debounce and stale-request cancellation.
 * Returns the address when resolved, otherwise a coordinate fallback, and `loading`
 * while the (debounced) request is in flight. Never throws.
 */
export function useReverseGeocode(
  lat: number | null,
  lng: number | null,
  language?: string,
  enabled = true,
): { label: string | null; loading: boolean } {
  const [label, setLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setLabel(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    const controller = new AbortController();

    const timer = setTimeout(() => {
      reverseGeocode(lat, lng, { signal: controller.signal, language })
        .then((address) => {
          setLabel(address ?? formatCoords(lat, lng));
          setLoading(false);
        })
        .catch(() => {
          setLabel(formatCoords(lat, lng));
          setLoading(false);
        });
    }, DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [lat, lng, language, enabled]);

  return { label, loading };
}
