import { useEffect, useState } from "react";
import { reverseGeocode, formatCoords } from "../lib/reverse-geocode";

/** Debounce before hitting the network so panning doesn't fire per-event. */
export const REVERSE_GEOCODE_DEBOUNCE_MS = 400;

export interface ReverseGeocodeState {
  /** Human-readable address, or formatted coordinates as a fallback. */
  label: string | null;
  /** True while the (debounced) request is in flight. */
  loading: boolean;
  /** True when the label is the coordinate fallback (offline / 429 / error). */
  isFallback: boolean;
}

/**
 * Resolves an address for lat/lng with a debounce and stale-request cancellation.
 *
 * The label is cleared as soon as the center changes so an old address can never
 * linger next to new coordinates. When the request is aborted (the center moved
 * again or the component unmounted) the `active` guard prevents the stale
 * response from writing state. Failures fall back to formatted coordinates and
 * flag `isFallback`; the hook never throws.
 */
export function useReverseGeocode(
  lat: number | null,
  lng: number | null,
  language?: string,
  enabled = true,
): ReverseGeocodeState {
  const [label, setLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isFallback, setIsFallback] = useState(false);

  useEffect(() => {
    if (!enabled || lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      setLabel(null);
      setLoading(false);
      setIsFallback(false);
      return;
    }

    let active = true;
    setLoading(true);
    setIsFallback(true);
    setLabel(null);

    const controller = new AbortController();

    const timer = setTimeout(() => {
      reverseGeocode(lat, lng, { signal: controller.signal, language })
        .then((address) => {
          if (!active) return;
          setLabel(address ?? formatCoords(lat, lng));
          setIsFallback(address === null);
          setLoading(false);
        })
        .catch(() => {
          if (!active) return;
          setLabel(formatCoords(lat, lng));
          setIsFallback(true);
          setLoading(false);
        });
    }, REVERSE_GEOCODE_DEBOUNCE_MS);

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [lat, lng, language, enabled]);

  return { label, loading, isFallback };
}
