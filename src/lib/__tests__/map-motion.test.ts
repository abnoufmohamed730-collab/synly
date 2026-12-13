import { describe, expect, it, vi } from "vitest";
import type { Map as MaplibreMap } from "maplibre-gl";
import {
  FOCUS_FLIGHT_CURVE,
  FOCUS_FLIGHT_DURATION_MS,
  FOCUS_FLIGHT_PITCH,
  easeInOutCubic,
  flyToCinematicFocus,
} from "../map-motion";

const createMap = () => {
  const flyTo = vi.fn();
  return { map: { flyTo } as unknown as MaplibreMap, flyTo };
};

describe("easeInOutCubic", () => {
  it("maps the endpoints and stays monotonic", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 12);

    const samples = Array.from({ length: 101 }, (_, index) => easeInOutCubic(index / 100));
    for (let index = 1; index < samples.length; index += 1) {
      expect(samples[index]).toBeGreaterThanOrEqual(samples[index - 1]);
    }
  });
});

describe("flyToCinematicFocus", () => {
  it("uses the calm cinematic parameters and respects reduced motion", () => {
    const { map, flyTo } = createMap();

    flyToCinematicFocus(map, 30.0444, 31.2357);

    expect(flyTo).toHaveBeenCalledTimes(1);
    expect(flyTo).toHaveBeenCalledWith({
      center: [31.2357, 30.0444],
      zoom: 16,
      pitch: FOCUS_FLIGHT_PITCH,
      curve: FOCUS_FLIGHT_CURVE,
      easing: expect.any(Function),
      duration: FOCUS_FLIGHT_DURATION_MS,
      essential: false,
    });
  });

  it("honours explicit overrides", () => {
    const { map, flyTo } = createMap();
    const easing = (progress: number) => progress;

    flyToCinematicFocus(map, 1, 2, { zoom: 14, pitch: 0, curve: 1, easing, duration: 1000 });

    expect(flyTo).toHaveBeenCalledWith({
      center: [2, 1],
      zoom: 14,
      pitch: 0,
      curve: 1,
      easing,
      duration: 1000,
      essential: false,
    });
  });
});