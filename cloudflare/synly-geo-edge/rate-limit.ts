/**
 * Rate limiting for the Synly geo edge worker.
 *
 * Two strategies, picked at request time:
 *  1. Shared Cloudflare Rate Limiting binding (`RATE_LIMITER`) when it is
 *     provisioned — the counter is shared across isolates/colo, giving a real
 *     distributed limit.
 *  2. Per-isolate in-memory counter fallback — used when the binding is absent
 *     (local dev / `wrangler dev` / dry-run / accounts without the binding) or
 *     when the binding call fails. This keeps the endpoint protected even
 *     without bindings, though it is not globally shared.
 *
 * Binding failures degrade to the in-memory path rather than failing open to
 * unlimited traffic or hard-failing every request.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Epoch-ms timestamp when the current window resets. */
  reset: number;
  limit: number;
  /** Which implementation enforced the limit (for diagnostics/headers). */
  source: "binding" | "memory";
}

/** Minimal shape of Cloudflare's Rate Limiting binding (`RATE_LIMITER`). */
export interface RateLimitBinding {
  limit(req: {
    key: string;
    categoricalAsserts?: Record<string, string>;
  }): Promise<{ success: boolean; limit: number; remaining: number; reset: number }>;
}

export interface RateLimitEnv {
  RATE_LIMITER?: RateLimitBinding;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
}

interface Bucket {
  count: number;
  start: number;
}

const memoryBuckets = new Map<string, Bucket>();

function resolveConfig(env: RateLimitEnv): { max: number; windowMs: number; enabled: boolean } {
  const max = Number(env.RATE_LIMIT_MAX ?? 60);
  const windowMs = Number(env.RATE_LIMIT_WINDOW_SECONDS ?? 60) * 1000;
  const enabled = Number.isFinite(max) && max > 0 && Number.isFinite(windowMs) && windowMs > 0;
  return { max, windowMs, enabled };
}

/** In-memory per-isolate fallback (used when no binding is available). */
export function memoryRateLimit(
  ip: string,
  env: RateLimitEnv,
  now: number = Date.now(),
): RateLimitResult {
  const { max, windowMs, enabled } = resolveConfig(env);
  if (!enabled) {
    // Misconfigured/disabled limit: allow, but report the configured cap.
    return { allowed: true, remaining: max, reset: now, limit: max, source: "memory" };
  }
  const bucket = memoryBuckets.get(ip);
  if (!bucket || now - bucket.start >= windowMs) {
    memoryBuckets.set(ip, { count: 1, start: now });
    return { allowed: true, remaining: max - 1, reset: now + windowMs, limit: max, source: "memory" };
  }
  bucket.count += 1;
  return {
    allowed: bucket.count <= max,
    remaining: Math.max(0, max - bucket.count),
    reset: bucket.start + windowMs,
    limit: max,
    source: "memory",
  };
}

/** Seconds until `reset` (for Retry-After / X-RateLimit-Reset). Never below 1. */
export function retryAfterSeconds(reset: number, now: number = Date.now()): number {
  return Math.max(1, Math.ceil((reset - now) / 1000));
}

/**
 * Enforce a limit: use the shared binding when present, otherwise fall back to
 * the in-memory counter. Never throws; binding errors fall back to memory.
 */
export async function checkRateLimit(
  ip: string,
  env: RateLimitEnv,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  if (env.RATE_LIMITER) {
    try {
      const res = await env.RATE_LIMITER.limit({ key: ip });
      return {
        allowed: res.success,
        remaining: res.remaining,
        reset: res.reset,
        limit: res.limit,
        source: "binding",
      };
    } catch {
      // Fall through to in-memory on binding errors (fail-safe, not fail-open).
    }
  }
  return memoryRateLimit(ip, env, now);
}

/** Diagnostic rate-limit headers (safe to attach to any response). */
export function rateLimitHeaders(
  result: RateLimitResult,
  now: number = Date.now(),
): Record<string, string> {
  return {
    "x-ratelimit-limit": String(result.limit),
    "x-ratelimit-remaining": String(result.remaining),
    "x-ratelimit-reset": String(Math.max(0, Math.ceil((result.reset - now) / 1000))),
    "x-ratelimit-scope": result.source,
  };
}

/** Test hook: clears the in-memory fallback (not used in the worker path). */
export function resetMemoryRateLimit(): void {
  memoryBuckets.clear();
}