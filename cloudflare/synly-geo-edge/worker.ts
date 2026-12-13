/**
 * Cloudflare Edge Worker for Synly geo requests (OSRM routing + reverse geocoding).
 *
 * Strict allowlist proxy (no open proxy):
 *   GET /osrm/route/v1/driving/* -> UPSTREAM_OSRM     (default router.project-osrm.org; driving-only)
 *   GET /geocode/reverse         -> UPSTREAM_GEOCODER  (default nominatim.openstreetmap.org)
 * Any other path/method/profile is rejected (404/405).
 *
 * - Edge caching via the Cache API with Cache-Control TTLs (routes 60s, geocode 1h).
 * - Per-client-IP rate limiting (in-memory per isolate; see README for global limits).
 * - CORS allowlist (ALLOWED_ORIGINS); 429 JSON when rate-limited; 403 for disallowed origins.
 *
 * The frontend opts in with VITE_GEO_EDGE_URL (falls back to direct when unset).
 * Deploy: `wrangler deploy` (see README.md). No secrets required (public upstreams).
 */

export interface Env {
  UPSTREAM_OSRM?: string;
  UPSTREAM_GEOCODER?: string;
  ALLOWED_ORIGINS?: string;
  RATE_LIMIT_MAX?: string;
  RATE_LIMIT_WINDOW_SECONDS?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const ROUTE_CACHE_SECONDS = 60;
const GEOCODE_CACHE_SECONDS = 3600;

const rateBuckets = new Map<string, { count: number; start: number }>();

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function allowedOrigins(env: Env): string[] {
  return (env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function originAllowed(origin: string | null, env: Env): boolean {
  if (!origin) return true; // non-browser caller (server/curl)
  const list = allowedOrigins(env);
  if (list.length === 0) return false; // fail closed when no allowlist is configured
  return list.some((allowed) => allowed === "*" || allowed === origin);
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
  const headers: Record<string, string> = {
    "access-control-allow-methods": "GET, OPTIONS",
    "access-control-allow-headers": "accept, content-type",
    "access-control-max-age": "600",
  };
  if (origin && originAllowed(origin, env)) {
    headers["access-control-allow-origin"] = origin;
    headers.vary = "Origin";
  }
  return headers;
}

function rateLimited(ip: string, env: Env): boolean {
  const max = Number(env.RATE_LIMIT_MAX ?? 60);
  const windowMs = Number(env.RATE_LIMIT_WINDOW_SECONDS ?? 60) * 1000;
  if (!Number.isFinite(max) || max <= 0) return false;
  if (!Number.isFinite(windowMs) || windowMs <= 0) return false;
  const now = Date.now();
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.start >= windowMs) {
    rateBuckets.set(ip, { count: 1, start: now });
    return false;
  }
  bucket.count += 1;
  return bucket.count > max;
}

function mapUpstream(pathname: string, search: string, env: Env): URL | null {
  const osrm = (env.UPSTREAM_OSRM ?? "https://router.project-osrm.org").replace(/\/+$/, "");
  const geocoder = (env.UPSTREAM_GEOCODER ?? "https://nominatim.openstreetmap.org").replace(/\/+$/, "");
  try {
    // Driving-only (the app's routing profile); other OSRM profiles are rejected.
    if (pathname.startsWith("/osrm/route/v1/driving/")) {
      return new URL(`${osrm}${pathname.slice("/osrm".length)}${search}`);
    }
    if (pathname === "/geocode/reverse") {
      return new URL(`${geocoder}/reverse${search}`);
    }
    return null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get("origin");

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin, env) });
    }
    if (request.method !== "GET") {
      return json(405, { error: "method_not_allowed" }, corsHeaders(origin, env));
    }
    if (!originAllowed(origin, env)) {
      return json(403, { error: "origin_not_allowed" }, corsHeaders(origin, env));
    }

    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (rateLimited(ip, env)) {
      return json(
        429,
        { error: "rate_limited" },
        { ...corsHeaders(origin, env), "retry-after": String(Number(env.RATE_LIMIT_WINDOW_SECONDS ?? 60)) },
      );
    }

    const upstream = mapUpstream(url.pathname, url.search, env);
    if (!upstream) {
      return json(404, { error: "path_not_allowed" }, corsHeaders(origin, env));
    }

    const cache = (caches as unknown as { default: Cache }).default;
    const cached = await cache.match(request);
    if (cached) {
      const headers = new Headers(cached.headers);
      for (const [key, value] of Object.entries(corsHeaders(origin, env))) headers.set(key, value);
      return new Response(cached.body, { status: cached.status, headers });
    }

    const upstreamResponse = await fetch(upstream, { headers: { accept: "application/json" } });
    if (!upstreamResponse.ok) {
      return json(upstreamResponse.status, { error: "upstream_error" }, corsHeaders(origin, env));
    }

    const cacheSeconds = url.pathname.startsWith("/osrm/") ? ROUTE_CACHE_SECONDS : GEOCODE_CACHE_SECONDS;
    const headers = new Headers(upstreamResponse.headers);
    headers.set("cache-control", `public, max-age=${cacheSeconds}`);
    const response = new Response(upstreamResponse.body, { status: upstreamResponse.status, headers });

    ctx.waitUntil(cache.put(request, response.clone()).catch(() => undefined));

    for (const [key, value] of Object.entries(corsHeaders(origin, env))) headers.set(key, value);
    return response;
  },
};