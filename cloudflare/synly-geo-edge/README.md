# Synly Geo Edge (Cloudflare Worker)

A small, deployment-ready Cloudflare Worker that proxies OSRM routing and
Nominatim reverse-geocoding through Cloudflare's edge with strict path
allowlisting, edge caching, per-IP rate limiting, and CORS allowlisting.

Rate limiting uses a shared Cloudflare Rate Limiting binding when one is
provisioned (`RATE_LIMITER`), with a per-isolate in-memory fallback when it is
not (local dev / dry-run / accounts without the binding) — see
[Rate limiting](#rate-limiting).

The frontend optionally points at it via `VITE_GEO_EDGE_URL`; when that variable
is unset, requests go direct to the upstream services (no behavior change).

## Endpoints (allowed)

| Method | Path                       | Upstream                                        | Edge cache |
| ------ | -------------------------- | ----------------------------------------------- | --------- |
| GET    | `/osrm/route/v1/driving/*` | `UPSTREAM_OSRM` (default `router.project-osrm.org`) | 60s    |
| GET    | `/geocode/reverse`         | `UPSTREAM_GEOCODER` (default `nominatim.openstreetmap.org`) | 1h |

OSRM is **driving-only** (the app's routing profile); other OSRM profiles
(e.g. walking/cycling/table) and other paths return `404`. Non-GET methods and
other geocode endpoints also return `404`/`405` — this is **not** an open proxy.

## Configuration (Worker vars / secrets)

Set via `wrangler.toml` `[vars]`, `wrangler deploy` vars, or the dashboard:

- `UPSTREAM_OSRM` — OSRM base URL (default `https://router.project-osrm.org`).
- `UPSTREAM_GEOCODER` — Nominatim base URL (default `https://nominatim.openstreetmap.org`).
- `ALLOWED_ORIGINS` — comma-separated allowed browser origins (e.g.
  `https://app.example.com,https://www.example.com`). Use `*` to allow any origin.
  **Required for browser traffic**; when unset the worker fails closed (403) for
  origin-bearing requests. (No secrets are needed — the upstreams are public.)
  Keep this in sync with the CSP `connect-src` in `vercel.json`.
- `RATE_LIMIT_MAX` — requests per client IP per window for the **in-memory
  fallback** (default `60`). When `RATE_LIMITER` is bound, the binding's own
  limit applies and these mirror it for consistency.
- `RATE_LIMIT_WINDOW_SECONDS` — fallback window length (default `60`).
- `RATE_LIMITER` (binding, not a var) — optional Cloudflare Rate Limiting
  binding. See [Rate limiting](#rate-limiting) to enable it in `wrangler.toml`.

## Rate limiting

Two modes, chosen at request time:

1. **Shared (binding-backed)** — when the optional `RATE_LIMITER` binding is
   provisioned in `wrangler.toml`, the worker calls Cloudflare's Rate Limiting
   API, giving a counter shared across isolates/colo (a real distributed cap).
2. **In-memory fallback** — when no binding is present (local dev,
   `wrangler dev`, dry-run, or an account/plan without the binding) or when the
   binding call fails, the worker uses a per-isolate in-memory counter. This
   still protects the endpoint, but is not globally shared. Binding failures
   degrade to the fallback rather than failing open to unlimited traffic.

To enable shared limiting, add the binding to `wrangler.toml` (see the commented
`[[unsafe.bindings]]` block) and redeploy:

```toml
[[unsafe.bindings]]
name = "RATE_LIMITER"
type = "ratelimit"
namespace_id = "<YOUR_RATE_LIMIT_NAMESPACE_ID>"
simple = { limit = 60, period = 60 }
```

### Rate-limit responses

When a client exceeds the limit the worker returns `429` with a JSON body
`{ "error": "rate_limited" }` and these headers:

- `Retry-After` — seconds until the window resets.
- `X-RateLimit-Limit` — the applicable cap.
- `X-RateLimit-Remaining` — requests remaining in the window.
- `X-RateLimit-Reset` — seconds until the window resets.
- `X-RateLimit-Scope` — `binding` (shared) or `memory` (per-isolate fallback).

Diagnostic rate-limit headers are also attached to non-limited responses so
clients can monitor headroom.

## Deploy

```bash
cd cloudflare/synly-geo-edge
npx wrangler deploy            # or: pnpm --dir ... exec wrangler deploy
```

Set `ALLOWED_ORIGINS` (and any upstream overrides) before/after deploy via the
dashboard or `wrangler secret put`/vars.

## Frontend integration

1. Deploy the worker and note its URL, e.g. `https://synly-geo-edge.<subdomain>.workers.dev`
   (or a custom domain).
2. Set the frontend env var (build-time) to that URL:

   ```bash
   VITE_GEO_EDGE_URL=https://synly-geo-edge.<subdomain>.workers.dev
   ```

   When unset, the app calls OSRM/Nominatim directly (the worker is not used).
3. **CSP:** `vercel.json` allows both the edge wildcard `https://*.workers.dev`
   AND the direct fallback hosts `https://router.project-osrm.org` and
   `https://nominatim.openstreetmap.org` in the CSP `connect-src`, so routing and
   reverse geocoding work whether the app calls the edge or falls back direct
   (when `VITE_GEO_EDGE_URL` is unset). If you deploy the edge on a **custom
   domain** instead, add that exact origin to the CSP `connect-src` too (the
   wildcard only covers `*.workers.dev`). If you forget, the browser will block
   edge requests and routing/geocoding will not use the edge (the app degrades
   to a direct line / coordinate label rather than failing silently).
4. Set `ALLOWED_ORIGINS` on the worker to your app origins (must match the CSP).

The worker adds CORS headers and handles `OPTIONS` preflight, so the browser can
call it cross-origin.

## Cache headers

- Routes: `public, max-age=60` (routes can change as the road network updates).
- Reverse geocoding: `public, max-age=3600` (addresses are stable).

Coordinates are rounded client-side (~111m routing / ~11m geocoding) before the
request, so the edge (and the frontend cache) see stable keys.

## Quick test

```bash
# preflight
curl -i -X OPTIONS https://synly-geo-edge.<sub>.workers.dev/geocode/reverse \
  -H "Origin: https://app.example.com"

# proxy a driving route (driving-only allowlist)
curl "https://synly-geo-edge.<sub>.workers.dev/osrm/route/v1/driving/31.2357,30.0444;31.2400,30.0500?overview=false" \
  -H "Origin: https://app.example.com"

# proxy a reverse geocode (ensure ALLOWED_ORIGINS includes your origin, or send no Origin for a server call)
curl "https://synly-geo-edge.<sub>.workers.dev/geocode/reverse?format=jsonv2&lat=30.0444&lon=31.2357" \
  -H "Origin: https://app.example.com"

# rate limit: exceed RATE_LIMIT_MAX in one window -> 429 + Retry-After / X-RateLimit-*
for i in $(seq 1 70); do
  curl -s -o /dev/null -D - "https://synly-geo-edge.<sub>.workers.dev/geocode/reverse?lat=30.0444&lon=31.2357" \
    -H "Origin: https://app.example.com" | grep -iE "^HTTP/|retry-after|x-ratelimit-" && break
done

# non-driving OSRM profile / disallowed path -> 404
curl -i "https://synly-geo-edge.<sub>.workers.dev/osrm/route/v1/walking/31.2357,30.0444;31.2400,30.0500"
curl -i "https://synly-geo-edge.<sub>.workers.dev/anything"
```

## Verification (dry-run / type-check — no deploy)

Run before deploying; neither touches production:

```bash
# from the repo root
pnpm verify:worker
# or, from this directory
npx wrangler deploy --dry-run
```

`wrangler deploy --dry-run` validates the worker config and bundles it and
exits non-zero on errors without uploading. Requires `wrangler` (fetched via
npx on first run) and network on first run. CI enforces this in the
`edge-and-worker-verify` job (`pnpm verify:worker`).

### Rate-limiter unit tests

The rate limiter (binding-backed + in-memory fallback, headers, retry-after) is
covered by `rate-limit.test.ts` and runs in the unit suite:

```bash
pnpm test:unit                  # includes cloudflare/**/*.test.ts
# or just the worker limiter:
pnpm vitest run cloudflare/synly-geo-edge/rate-limit.test.ts
```

## Notes

- No secrets are required (the proxied upstreams are public). If you move to a
  private/self-hosted upstream requiring auth, add a header via `wrangler secret`
  and inject it in `worker.ts` before forwarding.
- The worker is standalone (not part of the Vite app build). Type-check/deploy it
  with `wrangler` (Cloudflare provides Workers types). The pure rate-limiting
  logic lives in `rate-limit.ts` and is unit-tested with Vitest.
