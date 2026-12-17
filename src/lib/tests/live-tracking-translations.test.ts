import { describe, expect, it } from "vitest";
import liveTracking, { reasonKey, statusLabel } from "../translations/live-tracking";

describe("live-tracking translations (C1/C2)", () => {
  it("has identical EN/AR key sets", () => {
    expect(Object.keys(liveTracking.ar).sort()).toEqual(Object.keys(liveTracking.en).sort());
  });

  it("has no empty values in either language", () => {
    for (const [lang, dict] of [["en", liveTracking.en], ["ar", liveTrackingArSafe()]] as const) {
      for (const [key, value] of Object.entries(dict)) {
        expect(value.trim().length, `${lang}.${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("statusLabel resolves mapped statuses and falls back to humanized for unknowns", () => {
    const dict = (key: string) => liveTracking.en[key] ?? key;
    expect(statusLabel(dict, "accepted")).toBe("Accepted");
    expect(statusLabel(dict, "in_progress")).toBe("In progress");
    expect(statusLabel(dict, "cancelled")).toBe("Cancelled");
    expect(statusLabel(dict, "weird_status")).toBe("weird status");
  });

  it("reasonKey maps codes to keys present in both languages", () => {
    expect(reasonKey("traffic_delay")).toBe("liveTracking.reason.traffic_delay");
    expect(liveTracking.en[reasonKey("cancellation")]).toBe("Order/request cancellation reason");
    expect(liveTracking.ar[reasonKey("cancellation")]).toBe("سبب إلغاء الطلب");
  });
});

function liveTrackingArSafe(): Record<string, string> {
  return liveTracking.ar as Record<string, string>;
}
