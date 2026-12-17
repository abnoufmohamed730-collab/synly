# Synly Geo Edge (Cloudflare Worker)

A small, deployment-ready Cloudflare Worker that proxies OSRM routing and
Nominatim reverse-geocoding through Cloudflare's edge with strict path
allowlisting, edge caching, per-IP rate limiting, and CORS allowlisting.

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
- `RATE_LIMIT_MAX` — requests per client IP per window (default `60`).
- `RATE_LIMIT_WINDOW_SECONDS` — window length (default `60`).

Rate limiting is an in-memory per-isolate counter (approximate, per isolate —
not a global/distributed cap). For a true global/per-colo limit use a Cloudflare
Rate Limiting rule or a KV/Durable Object counter; the built-in limit is a first
line of defense.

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

## Notes

- No secrets are required (the proxied upstreams are public). If you move to a
  private/self-hosted upstream requiring auth, add a header via `wrangler secret`
  and inject it in `worker.ts` before forwarding.
- The worker is standalone (not part of the Vite app build). Type-check/deploy it
  with `wrangler` (Cloudflare provides Workers types).