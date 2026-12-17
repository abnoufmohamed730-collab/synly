import { beforeEach, describe, expect, it } from "vitest";
import {
  checkRateLimit,
  memoryRateLimit,
  rateLimitHeaders,
  resetMemoryRateLimit,
  retryAfterSeconds,
  type RateLimitBinding,
  type RateLimitEnv,
} from "./rate-limit";

const NOW = 1_700_000_000_000;

const env = (over: Partial<RateLimitEnv> = {}): RateLimitEnv => ({
  RATE_LIMIT_MAX: "3",
  RATE_LIMIT_WINDOW_SECONDS: "60",
  ...over,
});

const binding = (
  impl: (key: string) => Promise<{ success: boolean; limit: number; remaining: number; reset: number }>,
): RateLimitBinding => ({
  limit: async (req) => impl(req.key),
});

beforeEach(() => {
  resetMemoryRateLimit();
});

describe("memoryRateLimit", () => {
  it("allows up to the cap, then blocks within the window", () => {
    const results = [0, 1, 2, 3].map((i) => memoryRateLimit("ip-1", env(), NOW + i * 1000));
    expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
    expect(results[0]?.remaining).toBe(2);
    expect(results[2]?.remaining).toBe(0);
    expect(results[3]).toMatchObject({ allowed: false, remaining: 0, limit: 3, source: "memory" });
  });

  it("resets after the window elapses", () => {
    const e = env(); // cap 3, 60s window
    expect(memoryRateLimit("ip-2", e, NOW)?.allowed).toBe(true); // 1
    expect(memoryRateLimit("ip-2", e, NOW + 1000)?.allowed).toBe(true); // 2
    expect(memoryRateLimit("ip-2", e, NOW + 2000)?.allowed).toBe(true); // 3
    expect(memoryRateLimit("ip-2", e, NOW + 3000)?.allowed).toBe(false); // 4 blocked
    const after = memoryRateLimit("ip-2", e, NOW + 61_000); // new window
    expect(after).toMatchObject({ allowed: true, remaining: 2, source: "memory" });
  });

  it("keys counters per client ip", () => {
    const e = env();
    expect(memoryRateLimit("ip-a", e, NOW)?.allowed).toBe(true);
    expect(memoryRateLimit("ip-a", e, NOW)?.allowed).toBe(true);
    expect(memoryRateLimit("ip-a", e, NOW)?.allowed).toBe(true);
    expect(memoryRateLimit("ip-a", e, NOW)?.allowed).toBe(false);
    // a different ip is unaffected
    expect(memoryRateLimit("ip-b", e, NOW)?.allowed).toBe(true);
  });

  it("allows all when the config is disabled/invalid", () => {
    expect(memoryRateLimit("ip-c", env({ RATE_LIMIT_MAX: "0" }), NOW)?.allowed).toBe(true);
    expect(memoryRateLimit("ip-c", env({ RATE_LIMIT_MAX: "not-a-number" }), NOW)?.allowed).toBe(true);
  });
});

describe("checkRateLimit (binding-backed)", () => {
  it("uses the shared binding when present", async () => {
    let seenKey = "";
    const b = binding(async (key) => {
      seenKey = key;
      return { success: false, limit: 60, remaining: 0, reset: NOW + 30_000 };
    });
    const r = await checkRateLimit("ip-x", { RATE_LIMITER: b }, NOW);
    expect(seenKey).toBe("ip-x");
    expect(r).toMatchObject({ allowed: false, remaining: 0, limit: 60, source: "binding" });
    expect(r.reset).toBe(NOW + 30_000);
  });

  it("falls back to memory when the binding throws", async () => {
    const b = binding(async () => {
      throw new Error("binding unavailable");
    });
    const first = await checkRateLimit("ip-y", { RATE_LIMITER: b }, NOW);
    expect(first.source).toBe("memory");
    expect(first.allowed).toBe(true);
    const second = await checkRateLimit("ip-y", { RATE_LIMITER: b }, NOW + 1000);
    expect(second.source).toBe("memory");
    expect(second.allowed).toBe(true);
  });

  it("prefers the binding over the in-memory counter", async () => {
    // Memory would allow (cap 60), but the binding denies -> denied.
    const b = binding(async () => ({ success: false, limit: 1, remaining: 0, reset: NOW + 1000 }));
    const r = await checkRateLimit("ip-z", { RATE_LIMITER: b, RATE_LIMIT_MAX: "60" }, NOW);
    expect(r.source).toBe("binding");
    expect(r.allowed).toBe(false);
  });
});

describe("retryAfterSeconds / rateLimitHeaders", () => {
  it("computes a positive retry-after", () => {
    expect(retryAfterSeconds(NOW + 2_500, NOW)).toBe(3);
    expect(retryAfterSeconds(NOW, NOW)).toBe(1);
    expect(retryAfterSeconds(NOW - 5_000, NOW)).toBe(1);
  });

  it("emits diagnostic headers including the scope", () => {
    const headers = rateLimitHeaders(
      { allowed: false, remaining: 0, reset: NOW + 12_000, limit: 60, source: "binding" },
      NOW,
    );
    expect(headers["x-ratelimit-limit"]).toBe("60");
    expect(headers["x-ratelimit-remaining"]).toBe("0");
    expect(headers["x-ratelimit-reset"]).toBe("12");
    expect(headers["x-ratelimit-scope"]).toBe("binding");
  });
});