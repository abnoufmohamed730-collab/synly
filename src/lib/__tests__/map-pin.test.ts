import { describe, expect, it } from "vitest";
import { PIN_DROP_MS, getPinMotionClasses } from "../map-pin";

describe("center pin motion", () => {
  it("lifts the pin while the map is moving", () => {
    const classes = getPinMotionClasses("lifting");

    expect(classes).toContain("-translate-y-3");
    expect(classes).toContain("scale-105");
    expect(classes).toContain("shadow-lg");
  });

  it("drops the pin back with a small overshoot after it settles", () => {
    const classes = getPinMotionClasses("dropping");

    expect(classes).toContain("-translate-y-1");
    expect(classes).toContain("scale-[1.01]");
    expect(classes).toContain("shadow-md");
    expect(PIN_DROP_MS).toBeGreaterThan(0);
  });

  it("returns the pin to rest", () => {
    expect(getPinMotionClasses("idle")).toContain("translate-y-0");
    expect(getPinMotionClasses("idle")).toContain("scale-100");
  });
});