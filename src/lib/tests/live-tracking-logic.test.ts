import { describe, expect, it } from "vitest";
import {
  ALLOWED_STAGE_TRANSITIONS,
  REASONS,
  canAdvanceTo,
  formatEtaMinutes,
  formatFreshness,
  generatePin,
  getReasonLabel,
  isActiveTracking,
  isTerminal,
  isValidPin,
  nextStage,
} from "../live-tracking-logic";

describe("live tracking logic", () => {
  it("validates only 4-digit numeric PINs", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("0000")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("abcd")).toBe(false);
    expect(isValidPin("")).toBe(false);
    expect(isValidPin(null)).toBe(false);
    expect(isValidPin(undefined)).toBe(false);
  });

  it("generates a uniform 4-digit PIN", () => {
    const pin = generatePin();
    expect(pin).toMatch(/^[0-9]{4}$/);
  });

  it("resolves bilingual reason labels and falls back to the code", () => {
    expect(getReasonLabel("traffic_delay", "en")).toBe("Traffic / courier delay");
    expect(getReasonLabel("traffic_delay", "ar")).toBe("زحمة مرور أو تأخير المندوب");
    expect(getReasonLabel("cancellation", "ar")).toBe("سبب إلغاء الطلب");
    expect(getReasonLabel("unknown_code", "en")).toBe("unknown_code");
    expect(getReasonLabel(null, "en")).toBe("");
    expect(REASONS).toHaveLength(4);
  });

  it("classifies active vs terminal statuses", () => {
    expect(isActiveTracking("accepted")).toBe(true);
    expect(isActiveTracking("in_progress")).toBe(true);
    expect(isActiveTracking("pending")).toBe(false);
    expect(isTerminal("completed")).toBe(true);
    expect(isTerminal("cancelled")).toBe(true);
    expect(isTerminal("in_progress")).toBe(false);
  });

  it("only allows the accepted -> in_progress stage jump", () => {
    expect(ALLOWED_STAGE_TRANSITIONS).toEqual([{ from: "accepted", to: "in_progress" }]);
    expect(canAdvanceTo("accepted", "in_progress")).toBe(true);
    expect(canAdvanceTo("in_progress", "completed")).toBe(false);
    expect(canAdvanceTo("completed", "in_progress")).toBe(false);
    expect(nextStage("accepted")).toBe("in_progress");
    expect(nextStage("in_progress")).toBeNull();
    expect(nextStage("completed")).toBeNull();
  });

  it("formats ETA minutes with pluralization", () => {
    expect(formatEtaMinutes(0, "en")).toEqual({ value: "0", unit: "min" });
    expect(formatEtaMinutes(1, "en")).toEqual({ value: "1", unit: "min" });
    expect(formatEtaMinutes(5, "en")).toEqual({ value: "5", unit: "min" });
    expect(formatEtaMinutes(1, "ar")).toEqual({ value: "1", unit: "دقيقة" });
    expect(formatEtaMinutes(5, "ar")).toEqual({ value: "5", unit: "دقائق" });
  });

  it("formats freshness relative to a fixed clock", () => {
    const now = new Date("2026-12-13T12:00:00Z").getTime();
    expect(formatFreshness(null, now, "en")).toBe("No updates yet");
    expect(formatFreshness(new Date(now).toISOString(), now, "en")).toBe("Updated just now");
    const fiveMinutes = new Date(now - 5 * 60_000).toISOString();
    expect(formatFreshness(fiveMinutes, now, "en")).toBe("Updated 5m ago");
    const twoHours = new Date(now - 2 * 3_600_000).toISOString();
    expect(formatFreshness(twoHours, now, "en")).toBe("Updated 2h ago");
    expect(formatFreshness(fiveMinutes, now, "ar")).toBe("منذ 5 دقائق");
  });
});
