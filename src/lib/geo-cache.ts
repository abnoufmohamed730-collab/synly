/**
 * Shared geo request cache for OSRM routing and reverse geocoding.
 *
 * What it provides:
 *  - Coordinate bucketing: rounds coordinates to ~111m (routing) / ~11m
 *    (reverse geocoding) so GPS jitter or nearby queries share one key
 *    instead of firing redundant network requests.
 *  - TTL cache: a bounded in-memory LRU (primary) mirrored to sessionStorage
 *    (survives reloads within the tab).
 *  - In-flight deduplication: concurrent identical requests share a single promise.
 *  - Cooldown (circuit-breaker): after HTTP 429/5xx it stops hitting upstream for
 *    COOLDOWN_MS and serves stale cached data (within a stale window) instead.
 *  - Optional edge proxy: VITE_GEO_EDGE_URL routes through the Cloudflare worker;
 *    when unset, requests go direct to the upstream hosts.
 *
 * Framework-agnostic and SSR-safe: storage access is guarded (typeof window), and
 * in-memory caching works even when storage is unavailable (e.g. node tests/SSR).
 */

export const ROUTE_COORD_DECIMALS = 3;
export const REVERSE_GEOCODE_COORD_DECIMALS = 4;

/** 10–15 min for routes. */
export const ROUTE_CACHE_TTL_MS = 12 * 60 * 1000;
/** 30–60 min for reverse geocoding. */
export const REVERSE_GEOCODE_CACHE_TTL_MS = 45 * 60 * 1000;

const GEO_CACHE_MAX_ENTRIES = 200;
/** How long past TTL an entry may still be served during a cooldown. */
const STALE_ALLOW_MS = 10 * 60 * 1000;
/** Cooldown applied after a 429/5xx before the next upstream attempt. */
const COOLDOWN_MS = 60_000;
const SESSION_PREFIX = "synly:geo:";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  storedAt: number;
}

const memory = new Map<string, CacheEntry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const cooldowns = new Map<string, number>();

export class HttpStatusError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

/** True for 429 and 5xx — the statuses that should trigger cooldown + stale fallback. */
export function isBackpressureError(error: unknown): error is HttpStatusError {
  return error instanceof HttpStatusError && (error.status === 429 || (error.status >= 500 && error.status < 600));
}

function storageAvailable(): boolean {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

function readSessionEntry<T>(key: string): CacheEntry<T> | null {
  if (!storageAvailable()) return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("value" in parsed) ||
      typeof parsed.expiresAt !== "number" ||
      typeof parsed.storedAt !== "number"
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionEntry<T>(key: string, entry: CacheEntry<T>): void {
  if (!storageAvailable()) return;
  try {
    window.sessionStorage.setItem(SESSION_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Quota/private mode: the in-memory cache still works for this page.
  }
}

function pickEntry<T>(key: string): CacheEntry<T> | null {
  const mem = memory.get(key) as CacheEntry<T> | undefined;
  if (mem) return mem;
  return readSessionEntry<T>(key);
}

function isFresh<T>(entry: CacheEntry<T> | null, now: number): boolean {
  return entry !== null && entry.expiresAt > now;
}

function isStaleUsable<T>(entry: CacheEntry<T> | null, now: number, staleTtlMs: number): boolean {
  return entry !== null && entry.storedAt + staleTtlMs > now;
}

/** Insert into the bounded LRU, evicting the least-recently-used entry when over capacity. */
function remember<T>(key: string, entry: CacheEntry<T>): void {
  memory.delete(key); // refresh recency
  memory.set(key, entry as CacheEntry<unknown>);
  while (memory.size > GEO_CACHE_MAX_ENTRIES) {
    const oldest = memory.keys().next().value;
    if (oldest === undefined) break;
    memory.delete(oldest);
  }
}

/** Drop all cached entries, in-flight promises, cooldowns and the sessionStorage mirror. */
export function clearGeoCaches(): void {
  memory.clear();
  inflight.clear();
  cooldowns.clear();
  if (storageAvailable()) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < window.sessionStorage.length; i += 1) {
        const key = window.sessionStorage.key(i);
        if (key && key.startsWith(SESSION_PREFIX)) keys.push(key);
      }
      keys.forEach((key) => window.sessionStorage.removeItem(key));
    } catch {
      /* ignore */
    }
  }
}

/** Round a coordinate to the given decimal precision (stable for cache keys). */
export function roundCoord(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function fmtCoord(value: number, decimals: number): string {
  return String(roundCoord(value, decimals));
}

/** Cache key for a route, bucketed to ~111m and scoped to the endpoint base. */
export function routeCacheKey(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
  base: string,
): string {
  return `${base}|r|${fmtCoord(fromLat, ROUTE_COORD_DECIMALS)},${fmtCoord(fromLng, ROUTE_COORD_DECIMALS)}|${fmtCoord(toLat, ROUTE_COORD_DECIMALS)},${fmtCoord(toLng, ROUTE_COORD_DECIMALS)}`;
}

/** Cache key for reverse geocoding, bucketed to ~11m and scoped to base + language. */
export function reverseGeocodeCacheKey(lat: number, lng: number, base: string, language?: string): string {
  return `${base}|g|${fmtCoord(lat, REVERSE_GEOCODE_COORD_DECIMALS)},${fmtCoord(lng, REVERSE_GEOCODE_COORD_DECIMALS)}|${language ?? ""}`;
}

export interface CachedFetchOptions {
  ttlMs: number;
  /** How long past TTL an entry may be served during a cooldown/failure (default 10 min). */
  staleTtlMs?: number;
  signal?: AbortSignal;
  /** Performs the network call. Reject with HttpStatusError(429/5xx) to trigger cooldown+stale fallback. */
  fetchFn: (signal: AbortSignal | undefined) => Promise<unknown>;
}

/**
 * Return a cached value, or fetch (deduplicated across callers) and cache it.
 * - Fresh cache hit -> returned without network.
 * - In-flight identical request -> shares the caller's promise (single network call).
 * - 429/5xx (HttpStatusError) -> sets a cooldown and returns stale data if available.
 * - Aborted -> returns null without caching.
 * - Other network failure -> returns stale data if available, else null.
 */
export async function cachedFetch<T>(key: string, options: CachedFetchOptions): Promise<T | null> {
  const { ttlMs, staleTtlMs = STALE_ALLOW_MS, signal, fetchFn } = options;
  const now = () => Date.now();

  const cooldownUntil = cooldowns.get(key) ?? 0;
  if (now() < cooldownUntil) {
    const stale = pickEntry<T>(key);
    return isStaleUsable(stale, now(), staleTtlMs) ? (stale!.value as T) : null;
  }

  const fresh = pickEntry<T>(key);
  if (isFresh(fresh, now())) return fresh!.value as T;

  const inflightPromise = inflight.get(key);
  if (inflightPromise) return inflightPromise as Promise<T | null>;

  const promise = (async (): Promise<T | null> => {
    try {
      const value = (await fetchFn(signal)) as T | null;
      if (value === null || value === undefined) return null; // never cache negative results
      const entry: CacheEntry<T> = { value, expiresAt: now() + ttlMs, storedAt: now() };
      remember(key, entry);
      writeSessionEntry(key, entry);
      return value;
    } catch (error) {
      if (isBackpressureError(error)) {
        cooldowns.set(key, now() + COOLDOWN_MS);
        const stale = pickEntry<T>(key);
        return isStaleUsable(stale, now(), staleTtlMs) ? (stale!.value as T) : null;
      }
      if (signal?.aborted) return null; // aborted -> no cache, no cooldown
      const stale = pickEntry<T>(key);
      return isStaleUsable(stale, now(), staleTtlMs) ? (stale!.value as T) : null;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

// --- Optional edge proxy resolution (VITE_GEO_EDGE_URL) ---

export function resolveEdgeBase(): string | null {
  const env = import.meta.env as unknown as Record<string, string | undefined>;
  const configured = env.VITE_GEO_EDGE_URL;
  if (!configured || !configured.trim()) return null;
  return configured.trim().replace(/\/+$/, "");
}

export type GeoApiKind = "routing" | "geocoding";

/**
 * Base URL for a geo API: through the Cloudflare edge when VITE_GEO_EDGE_URL is
 * set (`/osrm` or `/geocode` prefix), otherwise the direct upstream base.
 */
export function resolveGeoApiBase(kind: GeoApiKind, directBase: string): string {
  const edge = resolveEdgeBase();
  if (!edge) return directBase;
  return `${edge}/${kind === "routing" ? "osrm" : "geocode"}`;
}