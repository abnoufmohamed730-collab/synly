import { describe, expect, it } from "vitest";
import { formatRouteDistance, formatRouteEta } from "../route-format";

describe("route formatting", () => {
  it("formats road distance in kilometers with one decimal (English)", () => {
    expect(formatRouteDistance(3000, "en")).toEqual({ value: "3.0", unit: "km" });
    expect(formatRouteDistance(1234, "en")).toEqual({ value: "1.2", unit: "km" });
    expect(formatRouteDistance(0, "en")).toEqual({ value: "0.0", unit: "km" });
  });

  it("formats distance in Arabic with the localized unit", () => {
    expect(formatRouteDistance(3000, "ar")).toEqual({ value: "3.0", unit: "كم" });
  });

  it("treats non-finite/negative distances as zero", () => {
    expect(formatRouteDistance(Number.NaN, "en")).toEqual({ value: "0.0", unit: "km" });
    expect(formatRouteDistance(-10, "ar")).toEqual({ value: "0.0", unit: "كم" });
  });

  it("rounds ETA up to whole minutes (English)", () => {
    expect(formatRouteEta(300, "en")).toEqual({ value: "5", unit: "min" });
    expect(formatRouteEta(301, "en")).toEqual({ value: "6", unit: "min" });
    expect(formatRouteEta(60, "en")).toEqual({ value: "1", unit: "min" });
    expect(formatRouteEta(90, "en")).toEqual({ value: "2", unit: "min" });
  });

  it("uses Arabic singular/plural minutes correctly", () => {
    expect(formatRouteEta(60, "ar")).toEqual({ value: "1", unit: "دقيقة" });
    expect(formatRouteEta(61, "ar")).toEqual({ value: "2", unit: "دقائق" });
    expect(formatRouteEta(300, "ar")).toEqual({ value: "5", unit: "دقائق" });
  });

  it("does not invent an ETA for an invalid route duration", () => {
    expect(formatRouteEta(Number.NaN, "en")).toEqual({ value: "0", unit: "min" });
    expect(formatRouteEta(0, "ar")).toEqual({ value: "0", unit: "دقيقة" });
  });
});