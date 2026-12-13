import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cachedFetch,
  clearGeoCaches,
  HttpStatusError,
  resolveGeoApiBase,
  reverseGeocodeCacheKey,
  routeCacheKey,
  roundCoord,
} from "../geo-cache";

beforeEach(() => {
  clearGeoCaches();
});

afterEach(() => {
  clearGeoCaches();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("coordinate bucketing", () => {
  it("rounds coordinates to the requested precision", () => {
    expect(roundCoord(30.0601, 3)).toBe(30.06);
    expect(roundCoord(30.0604, 3)).toBe(30.06);
    expect(roundCoord(30.0605, 3)).toBe(30.061);
    expect(roundCoord(30.06011, 4)).toBe(30.0601);
  });

  it("buckets routing coords (~111m) but keeps reverse-geocode precision (~11m)", () => {
    const base = "https://upstream.example";
    // routing: sub-0.001 (well under ~111m) differences share a key
    expect(routeCacheKey(30.0601, 31.2601, 30.0701, 31.2701, base))
      .toBe(routeCacheKey(30.0604, 31.2604, 30.0704, 31.2704, base));
    // a real change at the 3rd decimal differs
    expect(routeCacheKey(30.0601, 31.2601, 30.0701, 31.2701, base))
      .not.toBe(routeCacheKey(30.0601, 31.2601, 30.0801, 31.2801, base));
    // reverse geocode: sub-0.0001 shares, 0.0001+ differs (~11m buckets)
    expect(reverseGeocodeCacheKey(30.06011, 31.26011, base))
      .toBe(reverseGeocodeCacheKey(30.06014, 31.26014, base));
    expect(reverseGeocodeCacheKey(30.0601, 31.2601, base))
      .not.toBe(reverseGeocodeCacheKey(30.0602, 31.2602, base));
    // keys are scoped to endpoint base and language
    expect(reverseGeocodeCacheKey(30.06, 31.26, base, "en"))
      .not.toBe(reverseGeocodeCacheKey(30.06, 31.26, base, "ar"));
  });
});

describe("cachedFetch", () => {
  it("expires entries after the TTL and refetches", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValue("v1");
    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBe("v1");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1001);
    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBe("v1");
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent identical requests into a single fetch", async () => {
    let resolveFetch!: (value: string) => void;
    const fetchFn = vi.fn(() => new Promise<string>((resolve) => { resolveFetch = resolve; }));
    const p1 = cachedFetch("k", { ttlMs: 100000, fetchFn });
    const p2 = cachedFetch("k", { ttlMs: 100000, fetchFn });
    resolveFetch("shared");
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe("shared");
    expect(r2).toBe("shared");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("falls back to stale data on 429 and enters a cooldown", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockResolvedValue("stale-value");
    await cachedFetch("k", { ttlMs: 1000, fetchFn }); // prime
    vi.advanceTimersByTime(1001); // expired (past TTL) but within the stale window
    fetchFn.mockImplementationOnce(() => Promise.reject(new HttpStatusError(429)));

    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBe("stale-value"); // stale fallback
    expect(fetchFn).toHaveBeenCalledTimes(2); // attempted the 429

    fetchFn.mockClear();
    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBe("stale-value"); // cooldown: no fetch
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("returns null and cools down on 429 when nothing is cached", async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn().mockImplementation(() => Promise.reject(new HttpStatusError(429)));
    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBeNull();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    fetchFn.mockClear();
    expect(await cachedFetch("k", { ttlMs: 1000, fetchFn })).toBeNull(); // cooldown: no fetch
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("routes through the edge proxy when VITE_GEO_EDGE_URL is set, else direct", () => {
    const direct = "https://upstream.example";
    expect(resolveGeoApiBase("routing", direct)).toBe(direct);
    expect(resolveGeoApiBase("geocoding", direct)).toBe(direct);
    vi.stubEnv("VITE_GEO_EDGE_URL", "https://edge.example.com/");
    expect(resolveGeoApiBase("routing", direct)).toBe("https://edge.example.com/osrm");
    expect(resolveGeoApiBase("geocoding", direct)).toBe("https://edge.example.com/geocode");
  });
});