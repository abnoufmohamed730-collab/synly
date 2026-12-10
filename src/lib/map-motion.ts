import type { Map as LeafletMap } from "leaflet";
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

/** Duration for programmatic flyTo/pan transitions (seconds). */
export const FLY_TO_DURATION = 0.6;

export const MAP_MOTION_OPTIONS = {
  zoomSnap: MAP_ZOOM_SNAP,
  zoomDelta: MAP_ZOOM_DELTA,
  wheelPxPerZoomLevel: MAP_WHEEL_PX_PER_ZOOM_LEVEL,
  wheelDebounceTime: MAP_WHEEL_DEBOUNCE_TIME,
  zoomAnimation: true,
  markerZoomAnimation: true,
  fadeAnimation: true,
} as const;

/**
 * Leaflet's flyTo is rAF-driven with an ease-out curve and an internal
 * distance/zoom coupling; duration is the only public tuning knob. Keep it
 * short enough to feel immediate but long enough to glide at 90/120Hz.
 */
export function flyToLocation(
  map: LeafletMap,
  lat: number,
  lng: number,
  zoom: number = LOCATION_ZOOM,
  duration: number = FLY_TO_DURATION,
): void {
  map.flyTo([lat, lng], zoom, { duration, animate: true });
}