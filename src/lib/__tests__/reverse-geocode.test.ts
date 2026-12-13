import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REVERSE_GEOCODE_DEBOUNCE_MS } from "../../hooks/use-reverse-geocode";
import { reverseGeocode } from "../reverse-geocode";
import { clearGeoCaches } from "../geo-cache";

beforeEach(() => {
  clearGeoCaches();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reverseGeocode", () => {
  it("builds a road/suburb address", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ address: { road: "El Tapophy St", suburb: "Nasr City" } }),
      }),
    );

    await expect(reverseGeocode(30.0444, 31.2357, { language: "en" })).resolves.toBe(
      "El Tapophy St, Nasr City",
    );
  });

  it("falls back to display_name when address parts are empty", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ address: {}, display_name: "Cairo, Egypt" }),
      }),
    );

    await expect(reverseGeocode(30.0444, 31.2357)).resolves.toBe("Cairo, Egypt");
  });

  it("returns null on rate limiting", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 429 }));

    await expect(reverseGeocode(30.0444, 31.2357)).resolves.toBeNull();
  });

  it("returns null when the caller aborts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new Error("Aborted")), { once: true });
          }),
      ),
    );

    const controller = new AbortController();
    const pending = reverseGeocode(30.0444, 31.2357, { signal: controller.signal });
    controller.abort();

    await expect(pending).resolves.toBeNull();
  });

  it("does not request coordinates for invalid input", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(reverseGeocode(Number.NaN, 31.2357)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the documented 400ms debounce", () => {
    expect(REVERSE_GEOCODE_DEBOUNCE_MS).toBe(400);
  });
});