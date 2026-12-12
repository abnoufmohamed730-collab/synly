import { describe, expect, it } from "vitest";
import {
  easeOutCubic,
  interpolateAngle,
  interpolateCoordinates,
  interpolationDuration,
  shortestAngleDelta,
} from "../map-interpolation";

const to = { lat: 30.1, lng: 31.2 };

describe("interpolation easing", () => {
  it("easeOutCubic spans 0..1 and eases against linear", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875, 6);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });

  it("interpolates coordinates linearly and clamps progress", () => {
    const from = { lat: 30.0, lng: 31.0 };
    expect(interpolateCoordinates(from, to, 0)).toEqual(from);
    expect(interpolateCoordinates(from, to, 1)).toEqual(to);
    const mid = interpolateCoordinates(from, to, 0.5);
    expect(mid.lat).toBeCloseTo(30.05, 6);
    expect(mid.lng).toBeCloseTo(31.1, 6);
    expect(interpolateCoordinates(from, to, -1)).toEqual(from);
    expect(interpolateCoordinates(from, to, 2)).toEqual(to);
  });

  it("scales flight duration with distance but keeps it bounded", () => {
    const short = interpolationDuration({ lat: 30, lng: 31 }, { lat: 30.001, lng: 31.001 });
    expect(short).toBe(180);
    const long = interpolationDuration({ lat: 30, lng: 31 }, { lat: 45, lng: 40 });
    expect(long).toBe(900);
  });

  it("takes the shortest path for bearings", () => {
    expect(shortestAngleDelta(350, 10)).toBe(20);
    expect(shortestAngleDelta(10, 350)).toBe(-20);
    expect(Math.abs(shortestAngleDelta(0, 180))).toBe(180);
    expect(Math.abs(shortestAngleDelta(180, 0))).toBe(180);
  });

  it("interpolates angles across the dateline", () => {
    // The shortest path 350 -> 10 passes through 0, so the midpoint is 0.
    expect(interpolateAngle(350, 10, 0.5)).toBeCloseTo(0, 6);
    expect(interpolateAngle(350, 10, 1)).toBeCloseTo(10, 6);
    expect(interpolateAngle(10, 350, 0.5)).toBeCloseTo(0, 6);
  });
});