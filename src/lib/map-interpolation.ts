/**
 * Frame-rate independent marker interpolation.
 *
 * GPS/telemetry updates arrive at uneven intervals and at any rate. Lerping by a
 * fixed fraction per animation frame makes the marker speed depend on the
 * display refresh rate (120Hz vs 60Hz), so movement is timed instead: each
 * flight gets a duration derived from its distance and eases out over time.
 * A target that arrives mid-flight restarts from the current rendered position
 * rather than jumping to the new target.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { haversineMeters } from "./routing";

export interface MapCoords {
  lat: number;
  lng: number;
}

export interface InterpolationOptions {
  /** Maximum flight duration in milliseconds. */
  durationMs?: number;
  /** Distances at or below this snap instantly instead of animating. */
  epsilonMeters?: number;
}

const DEFAULT_DURATION_MS = 900;
const DEFAULT_MINIMUM_MS = 180;
const DEFAULT_MAXIMUM_MS = 900;
const DEFAULT_METERS_PER_MS = 30;
const DEFAULT_EPSILON_METERS = 1;

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - (1 - clamped) ** 3;
}

/** Duration scales with distance but stays in a snappy, bounded range. */
export function interpolationDuration(
  from: MapCoords,
  to: MapCoords,
  options: { minimumMs?: number; maximumMs?: number; metersPerMs?: number } = {},
): number {
  const {
    minimumMs = DEFAULT_MINIMUM_MS,
    maximumMs = DEFAULT_MAXIMUM_MS,
    metersPerMs = DEFAULT_METERS_PER_MS,
  } = options;
  const distance = haversineMeters(from, to);
  const byDistance = distance / metersPerMs;
  return Math.min(maximumMs, Math.max(minimumMs, byDistance));
}

export function interpolateCoordinates(from: MapCoords, to: MapCoords, progress: number): MapCoords {
  const t = Math.min(1, Math.max(0, progress));
  return {
    lat: from.lat + (to.lat - from.lat) * t,
    lng: from.lng + (to.lng - from.lng) * t,
  };
}

/** Shortest signed delta in degrees, normalized to [-180, 180). */
export function shortestAngleDelta(from: number, to: number): number {
  return ((to - from + 540) % 360) - 180;
}

export function interpolateAngle(from: number, to: number, progress: number): number {
  const rotated = from + shortestAngleDelta(from, to) * Math.min(1, Math.max(0, progress));
  return ((rotated % 360) + 360) % 360;
}

function canUseAnimationFrame(): boolean {
  return typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";
}

function now(): number {
  return typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();
}

/**
 * Returns a position that glides to `target` with rAF. When a new target arrives
 * mid-flight the animation restarts from the current rendered position, so the
 * marker never teleports. Updates closer than `epsilonMeters` snap immediately
 * (GPS jitter and near-identical fixes).
 */
export function useInterpolatedPosition(
  target: MapCoords,
  options: InterpolationOptions = {},
): MapCoords {
  const { durationMs = DEFAULT_DURATION_MS, epsilonMeters = DEFAULT_EPSILON_METERS } = options;
  const [position, setPosition] = useState<MapCoords>(target);
  const currentRef = useRef<MapCoords>(target);
  const targetRef = useRef<MapCoords>(target);
  const frameRef = useRef<number | null>(null);
  const flightRef = useRef<{ from: MapCoords; startedAt: number; duration: number } | null>(null);

  const stop = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    flightRef.current = null;
  }, []);

  useEffect(() => {
    targetRef.current = target;

    if (!canUseAnimationFrame()) {
      currentRef.current = target;
      setPosition(target);
      return;
    }

    const from = currentRef.current;
    const nextTarget = targetRef.current;
    if (haversineMeters(from, nextTarget) <= epsilonMeters) {
      currentRef.current = nextTarget;
      setPosition(nextTarget);
      stop();
      return;
    }

    const duration = Math.min(durationMs, interpolationDuration(from, nextTarget));
    flightRef.current = { from, startedAt: now(), duration };

    const step = (timestamp: number) => {
      const flight = flightRef.current;
      if (!flight) {
        return;
      }
      const raw = Math.min(1, (timestamp - flight.startedAt) / flight.duration);
      const next = interpolateCoordinates(flight.from, targetRef.current, easeOutCubic(raw));
      currentRef.current = next;
      setPosition(next);

      if (raw < 1) {
        frameRef.current = window.requestAnimationFrame(step);
        return;
      }

      currentRef.current = targetRef.current;
      setPosition(targetRef.current);
      frameRef.current = null;
      flightRef.current = null;
    };

    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = window.requestAnimationFrame(step);

    // Key the flight on coordinates, not object identity: a fresh object with the
    // same GPS fix should not restart the animation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return stop;
  }, [target.lat, target.lng, durationMs, epsilonMeters, stop]);

  return position;
}

/**
 * Interpolates a compass bearing (degrees, 0 = north) taking the shortest path.
 * A `null` target keeps the last known heading, because geolocation often omits
 * heading when the device is stationary; the marker should not snap to north.
 */
export function useInterpolatedHeading(target: number | null, options: { durationMs?: number } = {}): number | null {
  const { durationMs = 320 } = options;
  const [heading, setHeading] = useState<number | null>(target);
  const currentRef = useRef<number | null>(target);
  const targetRef = useRef<number | null>(target);
  const frameRef = useRef<number | null>(null);
  const flightRef = useRef<{ from: number; delta: number; startedAt: number; duration: number } | null>(null);

  const stop = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    flightRef.current = null;
  }, []);

  useEffect(() => {
    targetRef.current = target;

    // No heading reported (stationary or unsupported): hold the last bearing.
    if (target === null) return;

    if (!canUseAnimationFrame()) {
      currentRef.current = target;
      setHeading(target);
      return;
    }

    const from = currentRef.current;
    if (from === null) {
      currentRef.current = target;
      setHeading(target);
      stop();
      return;
    }

    const delta = shortestAngleDelta(from, target);
    if (Math.abs(delta) < 0.5) {
      currentRef.current = target;
      setHeading(target);
      stop();
      return;
    }

    const duration = Math.min(durationMs, Math.max(160, Math.abs(delta) * 4));
    flightRef.current = { from, delta, startedAt: now(), duration };

    const step = (timestamp: number) => {
      const flight = flightRef.current;
      if (!flight) return;
      const raw = Math.min(1, (timestamp - flight.startedAt) / flight.duration);
      const next = flight.from + flight.delta * easeOutCubic(raw);
      currentRef.current = next;
      setHeading(next);

      if (raw < 1) {
        frameRef.current = window.requestAnimationFrame(step);
        return;
      }

      currentRef.current = targetRef.current;
      setHeading(targetRef.current);
      frameRef.current = null;
      flightRef.current = null;
    };

    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = window.requestAnimationFrame(step);

    return stop;
  }, [target, durationMs, stop]);

  return heading;
}