import type { Map as MaplibreMap } from "maplibre-gl";
import { LOCATION_ZOOM } from "./location";

/**
 * Quarter-zoom increments keep wheel/pinch feel continuous without jumping
 * between integer levels, while avoiding the blur of fully fractional tiles.
 */
export const MAP_ZOOM_SNAP = 0.25;

/** Button/double-click step; the snap makes a half-level step feel gradual. */
export const MAP_ZOOM_DELTA = 0.5;

/**
 * Wheel pixels per zoom level. Higher = less sensitive and finer control;
 * 80 keeps a single mouse notch near one level while trackpads get finer steps.
 */
export const MAP_WHEEL_PX_PER_ZOOM_LEVEL = 80;

/** Frame-aligned wheel coalescing (~16ms): absorbs trackpad bursts without lag. */
export const MAP_WHEEL_DEBOUNCE_TIME = 16;

/**
 * Duration (milliseconds) for short programmatic transitions (picker autofill,
 * route fit). MapLibre's `duration` is in milliseconds.
 */
export const FLY_TO_DURATION = 600;

/**
 * Duration (milliseconds) of the cinematic initial-location flight. MapLibre's
 * `duration` is in milliseconds, hence the explicit suffix.
 */
export const FOCUS_FLIGHT_DURATION_MS = 2600;

/** Subtle pitch (degrees) the cinematic flight settles on. */
export const FOCUS_FLIGHT_PITCH = 22;

/**
 * Zoom curve for the cinematic flight. MapLibre's default is 1.42; 1.35 is a
 * calmer arc that keeps the zoom subordinate to the travel.
 */
export const FOCUS_FLIGHT_CURVE = 1.35;

/**
 * Cubic ease-in-out: slow start, steady middle, gentle arrival. MapLibre passes
 * a 0..1 progress value to the easing callback.
 */
export function easeInOutCubic(progress: number): number {
  if (progress < 0.5) return 4 * progress * progress * progress;
  return 1 - Math.pow(-2 * progress + 2, 3) / 2;
}

export interface CinematicFocusOptions {
  /** Target zoom; defaults to LOCATION_ZOOM (16). */
  zoom?: number;
  /** Camera pitch in degrees; defaults to FOCUS_FLIGHT_PITCH. */
  pitch?: number;
  /** Flight curve; defaults to FOCUS_FLIGHT_CURVE. */
  curve?: number;
  /** Progress easing; defaults to easeInOutCubic. */
  easing?: (progress: number) => number;
  /** Duration in milliseconds; defaults to FOCUS_FLIGHT_DURATION_MS. */
  duration?: number;
}

/**
 * Fly the camera to a user coordinate with a calm, cinematic arc.
 *
 * `essential: false` is intentional: MapLibre resolves a zero-duration ease
 * under `prefers-reduced-motion` instead of animating. Callers must not use
 * this for every GPS fix — reserve it for the initial acquisition or an
 * explicit recenter, and let tracking use panTo.
 */
export function flyToCinematicFocus(
  map: MaplibreMap,
  lat: number,
  lng: number,
  options: CinematicFocusOptions = {},
): void {
  map.flyTo({
    center: [lng, lat],
    zoom: options.zoom ?? LOCATION_ZOOM,
    pitch: options.pitch ?? FOCUS_FLIGHT_PITCH,
    curve: options.curve ?? FOCUS_FLIGHT_CURVE,
    easing: options.easing ?? easeInOutCubic,
    duration: options.duration ?? FOCUS_FLIGHT_DURATION_MS,
    essential: false,
  });
}

/**
 * MapLibre's flyTo is frame-driven with an ease-out curve and an internal
 * distance/zoom coupling; duration is the only public tuning knob. Keep it
 * short enough to feel immediate but long enough to glide at 90/120Hz.
 */
export function flyToLocation(
  map: MaplibreMap,
  lat: number,
  lng: number,
  zoom: number = LOCATION_ZOOM,
  duration: number = FLY_TO_DURATION,
): void {
  map.flyTo({ center: [lng, lat], zoom, duration, essential: true });
}
