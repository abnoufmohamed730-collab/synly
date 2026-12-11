# Synly

Synly connects drivers with trusted automotive service centers for roadside
assistance, repairs, and parts. Customers discover nearby centers, create service
requests (towing, battery, tire, fuel, lockout, mechanical, maintenance, spare
parts, other), and receive offers; vendors manage catalog/orders/requests; admins
review vendor verification. The app is bilingual (English / Arabic with RTL) and
uses Supabase (Auth, Postgres + PostGIS, Storage, Edge Functions, and SQL RPCs).

This README is the engineering guide: local setup, every environment variable,
the GitHub Actions secrets/variables matrix, migrations/Edge Functions/E2E
seeding, and the Vercel + Supabase deployment checklists.

---

## Tech stack

- **Frontend:** React 19, Vite 8, TypeScript, React Router 7, Tailwind CSS 3 +
  shadcn/ui (Radix), Recharts, Leaflet + react-leaflet (maps), framer-motion,
  react-hook-form + zod/resolvers, next-themes, sonner.
- **Backend / data:** Supabase — Auth (email/OTP), Postgres with RLS + PostGIS,
  Storage (private `verification-docs` bucket), SQL functions/RPCs, and Edge
  Functions (Deno).
- **Tests:** Playwright (`e2e-tests/`), Chromium.
- **Tooling:** pnpm (CI pins v11; Node 22 in CI), ESLint, `tsc --noEmit`.

## Repository layout (high level)

- `src/` — React app (pages, components, services, contexts, i18n).
- `supabase/migrations/` — ordered SQL migrations (source of truth for schema/RLS/functions).
- `supabase/functions/` — Edge Functions (`send-otp`, `verify-otp`,
  `reset-password`, `cleanup-verification-docs`, `delete-account`) + `_shared/http.ts`.
- `e2e-tests/` — Playwright specs + fixtures.
- `scripts/seed-e2e-users.mjs` — idempotent E2E user seeder.
- `.github/workflows/ci.yml` — `validate` (typecheck/lint/build/audit) and `e2e`
  (prepare test DB + Playwright) jobs.
- `vercel.json` — SPA rewrites + security headers + CSP.

## Prerequisites

- Node.js 22 (CI uses 22).
- pnpm (CI uses v11; match locally if possible).
- A Supabase project (dev/test) — URL + publishable/anon key. For migrations/
  functions you also need the Supabase CLI and DB access (see below).

## Local development

1. Install dependencies:
   ```bash
   pnpm install
   ```
2. Create your env file and fill it (see [Environment variables](#environment-variables)):
   ```bash
   cp .env.example .env
   # edit .env: at minimum VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY
   # (and VITE_MAP_TILE_URL for production builds).
   ```
3. Run the dev server:
   ```bash
   pnpm dev        # http://localhost:8080 (vite.config.ts)
   ```
4. Production build (requires the three build-time vars, enforced by
   `vite.config.ts`):
   ```bash
   pnpm build      # outputs to dist/
   ```

Notes:
- The app throws at startup if `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`
  are missing (`src/integrations/supabase/client.ts`). In dev, `VITE_MAP_TILE_URL`
  is optional (public OpenStreetMap fallback); the production build requires it.
- Playwright E2E runs its own Vite server on `http://127.0.0.1:4173`
  (`playwright-dyad.config.ts`), not the 8080 dev server.
- Edge Function CORS (dev) allows `http://localhost:5173`, `http://127.0.0.1:5173`,
  and `http://localhost:42101` only when `APP_ENV` is `development`/`local`
  (`supabase/functions/_shared/http.ts`). The `pnpm dev` port is 8080 — if you call
  Edge Functions from 8080 locally and get a 403, add `http://localhost:8080`
  (or your origin) to `APP_ALLOWED_ORIGINS`.

## Environment variables

> Never commit real secrets. Use `.env` locally and your platform/CI secret store
> in CI/production. Supabase Edge Function secrets belong in
> **Supabase → Edge Functions → Secrets** (or `supabase secrets set`), not in the
> browser bundle.

### Build / runtime (VITE_* — inlined into the browser bundle)

| Variable | Required | Used by | Notes |
|---|---|---|---|
| `VITE_SUPABASE_URL` | Yes (build + runtime) | client, build | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Yes (build + runtime) | client | publishable/anon key — **not** service-role |
| `VITE_MAP_TILE_URL` | Yes (production build) | map-config, vite.config | tile URL `{s}/{z}/{x}/{y}`; required by `vite.config.ts` for production |
| `VITE_MAP_TILE_ATTRIBUTION` | No | map-config | defaults to OpenStreetMap attribution |
| `VITE_MAP_DIRECTIONS_URL` | No | map-config | defaults to OSM directions |
| `VITE_MAP_VIEW_URL` | No | map-config | defaults to OSM |
| `VITE_OTP_CAPTCHA_PROVIDER` | No (optional) | CaptchaChallenge | `turnstile` \| `hcaptcha` \| `recaptcha`; must match the Edge Function provider |
| `VITE_OTP_CAPTCHA_SITE_KEY` | No (optional) | CaptchaChallenge | public site key; captcha hidden if unset |

### Supabase Edge Function secrets (server-side — set in Supabase)

`SUPABASE_URL`, `SUPABASE_ANON_KEY`/`SUPABASE_PUBLISHABLE_KEY`, and
`SUPABASE_SERVICE_ROLE_KEY` are auto-injected by Supabase for functions.
Add these in **Supabase → Edge Functions → Secrets** as needed:

| Variable | Required | Notes |
|---|---|---|
| `OTP_HASH_SECRET` | Yes (OTP/reset functions) | high-entropy secret; keep identical across `send-otp`, `verify-otp`, `reset-password` |
| `APP_ALLOWED_ORIGINS` | No (prod) | comma-separated exact HTTPS origins for production CORS (no paths/queries). Local origins auto-added only when `APP_ENV` is `development`/`local` |
| `APP_ENV` | No | set `development`/`local` only for non-prod previews to enable local CORS origins; otherwise production |
| `OTP_CAPTCHA_PROVIDER` + `OTP_CAPTCHA_SECRET` | No (optional) | enable OTP captcha; must match `VITE_OTP_CAPTCHA_*` |
| `OTP_IP_RATE_LIMIT_PER_HOUR` | No (default 30) | per-IP OTP request limit (1–1000) |
| `OTP_IP_COOLDOWN_SECONDS` | No (default 3) | min interval per IP (0–3600) |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE`, `WHATSAPP_OTP_TEMPLATE_AR`, `WHATSAPP_OTP_BUTTON_SUB_TYPE` | No (optional) | WhatsApp Cloud OTP (if used) |
| `SMS_PROVIDER_SID`, `SMS_PROVIDER_TOKEN`, `SMS_FROM_NUMBER` | No (optional) | Twilio SMS (if used) |

### E2E / test variables (local Playwright or CI)

| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_URL` / `E2E_SUPABASE_URL` | seed script / specs | isolated TEST project URL (never production) |
| `SUPABASE_SERVICE_ROLE_KEY` (alias `SUPABASE_SERVICE_KEY`) | seed script | test-project service_role — never commit |
| `E2E_TEST_USER_EMAIL/_PASSWORD`, `E2E_TEST_VENDOR_EMAIL/_PASSWORD`, `E2E_TEST_ADMIN_EMAIL/_PASSWORD` | seed script + specs | test users (customer required; vendor/admin optional) |
| `DYAD_TEST_SUPABASE_URL`, `DYAD_TEST_SUPABASE_ANON_KEY` | specs / config | test project URL + anon key |
| `DYAD_TEST_USER_EMAIL/_PASSWORD`, `DYAD_TEST_VENDOR_*`, `DYAD_TEST_ADMIN_*` | specs | test user credentials |
| `DYAD_TEST_BASE_URL` | playwright config | app base URL (default `http://127.0.0.1:4173`) |
| `DYAD_TEST_SLOW_MO` | playwright config | slow-mo delay (debugging) |
| `CI` | playwright config | set `true` in CI (reporters, workers, ignore live spec) |
| `SUPABASE_SECRET_KEY` | `phase1-phase2-live` fixture | service key for admin ops in the live spec |
| `SYNLY_LIVE_USER_PASSWORD`, `SYNLY_LIVE_VENDOR_PASSWORD` | `phase1-phase2-live` fixture | live user/vendor passwords |
| `DYAD_TEST_CASE_ENDPOINT`, `DYAD_TEST_CASE_TOKEN`, `DYAD_TEST_TIMING_INVOCATION` | `fixtures/dyad/dyad-test.ts` | external harness / timing hooks |
| `DYAD_PREVIEW_CDP_ENDPOINT`, `DYAD_PREVIEW_CDP_TOKEN` | config / specs | preview/CDP mode |

### Supabase CLI / operations

| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | Supabase CLI (link/db push, CI prep) | personal access token |
| `SUPABASE_DB_PASSWORD` | Supabase CLI (`link --password`), CI prep | database password |
| `E2E_DB_URL` | CI prep (preferred) | direct Postgres connection string for `supabase db push --db-url` |

### GitHub Actions: Variables vs Secrets (and which job uses them)

The CI workflow uses **different names/stores** for the same conceptual Supabase
project — be aware when configuring:

- **`validate` job → GitHub Variables** (`vars.*`), injected into `pnpm build`:
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_MAP_TILE_URL`.
  (The dependency audit is report-only while advisories are triaged.)
- **`e2e` job → GitHub Secrets** (`secrets.*`), used by the DB-prep step and the
  Playwright step:
  - `E2E_SUPABASE_URL` → prep `E2E_SUPABASE_URL`; Playwright `VITE_SUPABASE_URL` + `DYAD_TEST_SUPABASE_URL`
  - `E2E_SUPABASE_ANON_KEY` → Playwright `VITE_SUPABASE_PUBLISHABLE_KEY` + `DYAD_TEST_SUPABASE_ANON_KEY`
  - `E2E_TEST_USER_EMAIL/_PASSWORD`, `E2E_TEST_VENDOR_*`, `E2E_TEST_ADMIN_*` → prep (`E2E_TEST_*`) + Playwright (`DYAD_TEST_*`)
  - `E2E_SERVICE_ROLE_KEY` → prep (seed, as `SUPABASE_SERVICE_ROLE_KEY`)
  - `E2E_DB_URL` **or** `SUPABASE_ACCESS_TOKEN` + `SUPABASE_DB_PASSWORD` → prep (apply migrations)

**Important (P1-2):** `validate` reads `VITE_*` **Variables**, while `e2e` reads
`E2E_*` **Secrets**. The same Supabase project/keys are referenced under different
names and stores, so set both consistently (or standardize) — otherwise one job may
see stale/missing values. Recommended convention: keep the non-secret public
URL/publishable key as **Variables**, and test credentials, the service-role key,
and DB/access credentials as **Secrets**; ensure the `E2E_*` values mirror the
`VITE_*` values for the same test project (or unify the names in `ci.yml`).

Note: CI `validate` currently injects only the three `VITE_*` vars above. If you
need `VITE_MAP_TILE_ATTRIBUTION` or captcha vars in the CI-built artifact, add them
to the `validate` build env (or provide them via the job env).

## Database migrations

- `supabase/migrations/` is the **source of truth** (14 migrations, timestamp
  ordered): core schema, password-recovery OTP, phone E.164 constraints, column
  guards, verification documents, verification review RPC, OTP RPC/cleanup,
  verification submission limits, application RPCs, RLS tightening, order customer
  details, vendor dashboard stats, verification storage orphan cleanup, and account
  support/deletion.
- Apply in order to a target project. Workflow: confirm the target is the intended
  environment and a current backup exists, then `supabase link` + `supabase db push`
  (or the dashboard/Supabase migration workflow), then verify migration history and
  the affected policies/functions. **Never apply an unreviewed migration directly
  to production.**
- The CI `e2e` job's prep step applies **pending** migrations to the isolated test
  DB before Playwright (idempotent; see [E2E seeding](#e2e-seeding-workflow)).

## Edge Functions

Five functions under `supabase/functions/` (plus `_shared/http.ts`):
`send-otp`, `verify-otp`, `reset-password`, `cleanup-verification-docs`,
`delete-account`. `supabase/config.toml` sets `verify_jwt = true` only for
`delete-account` (the others use `false` but perform their own service-role /
caller checks). Deploy with:
```bash
supabase functions deploy <function-name>   # or deploy all
```
Set the function secrets listed above in Supabase. Privileged scheduled cleanups
(`cleanup_password_recovery_records`, the IP-limit cleanup, and
`cleanup-verification-docs`) are **not** scheduled automatically — invoke them from
a trusted server-side scheduler using the service-role key. `delete-account`
derives identity only from the verified JWT (no IDOR) and deletes storage objects
before the auth user.

## E2E seeding workflow

`scripts/seed-e2e-users.mjs` creates/updates the E2E users (customer + optional
vendor/admin) and ensures their `profiles` role, idempotently.

Locally:
```bash
export SUPABASE_URL="https://<test-project-ref>.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="<test-service-role-key>"
export E2E_TEST_USER_EMAIL="<test-customer-email>" E2E_TEST_USER_PASSWORD="<test-password>"
node scripts/seed-e2e-users.mjs
```

In CI, the `e2e` job's **Prepare Supabase test database** step (before Playwright):
1. applies pending migrations (`supabase db push --db-url "$E2E_DB_URL"`, or
   `supabase link` + `db push` with `SUPABASE_ACCESS_TOKEN` + `SUPABASE_DB_PASSWORD`), then
2. seeds the E2E users via `node scripts/seed-e2e-users.mjs`.
It **skips cleanly** (warning, exit 0) when `E2E_SUPABASE_URL` or the DB-connection
method / service-role credentials are not configured, and **fails clearly** if a
real migration/seed fails. Required secrets for it to actually run:
`E2E_SERVICE_ROLE_KEY` and (`E2E_DB_URL` or `SUPABASE_ACCESS_TOKEN` + `SUPABASE_DB_PASSWORD`).

## Vercel deployment checklist

1. Import the repo in Vercel; framework auto-detect (Vite), build `pnpm build`,
   output `dist`.
2. Add environment variables (Vercel → Settings → Environment Variables):
   `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_MAP_TILE_URL`
   (and optionally `VITE_MAP_TILE_ATTRIBUTION`, `VITE_OTP_CAPTCHA_PROVIDER`,
   `VITE_OTP_CAPTCHA_SITE_KEY`). VITE vars are inlined at build time — set them
   **before** building/redeploying.
3. `vercel.json` already provides SPA rewrites (`/(.*) → /index.html`) and security
   headers/CSP. If you use a licensed tile host, add its hostname to the CSP
   `img-src` in `vercel.json` (Vercel static headers don't derive CSP from build vars).
4. Redeploy after changing env vars (build-time inlining).

## Supabase production checklist

- Use **separate projects** for dev/staging and production; confirm the target is
  active before applying migrations or deploying functions.
- Apply migrations in order (backup first) via the approved workflow; verify
  migration history, RLS, and the affected functions/policies.
- Deploy Edge Functions and set their secrets (`OTP_HASH_SECRET`, etc.) in
  Supabase; keep `OTP_HASH_SECRET` consistent across OTP functions.
- Configure auth: redirect URLs, and (for Edge Function CORS) `APP_ENV` +
  `APP_ALLOWED_ORIGINS` with exact HTTPS origins (no wildcards).
- Configure custom SMTP (Resend/Brevo/SendGrid/Gmail app password) and the
  **Reset password** template (link with `{{ .ConfirmationURL }}` or OTP with
  `{{ .Token }}`), plus `/reset-password` and `/auth/callback` in Redirect URLs.
  The built-in email service is limited to a few emails per hour and often lands
  in spam. See `docs/supabase-auth-email.md`.
- Ensure the `verification-docs` Storage bucket is private (5 MiB, JPEG/PNG/PDF) with
  the intended policies; verify signed URLs expire as expected.
- Schedule the privileged cleanup functions with service-role credentials (not
  from browser code); no schedule is installed automatically.
- Do **not** run test-account seeding in production; ensure no
  `seed-test-accounts`/test-only function or credentials are deployed to production.
- Exercise RLS with owner, unrelated authenticated, admin, anon, and service-role
  identities; verify `delete-account` behavior (JWT-derived identity, storage cleanup,
  cascade) and the export flow.
- Keep backups; review migrations against the actual target schema before promoting.

## Testing

- `pnpm test` — Playwright (config `playwright-dyad.config.ts`, Chromium; the
  `phase1-phase2-live` spec is ignored under `CI`).
- `pnpm test:e2e:live` — the headed Phase 1/2 live flow (needs live credentials).
- E2E requires an **isolated Supabase test project** with migrations applied and
  users seeded (see [E2E seeding](#e2e-seeding-workflow)); otherwise tests that
  need the DB/users will fail or skip. There is no unit-test script — coverage is
  Playwright E2E.
- If you see the app stuck on `/login` during E2E, the Supabase URL/keys are
  unreachable or mispointed (e.g., a non-existent project reference) — check the
  `E2E_SUPABASE_URL`/anon secrets and the test project.

## Troubleshooting

- **Build fails** listing missing vars: `vite.config.ts` throws unless
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_MAP_TILE_URL` are set
  (production mode).
- **CORS 403 from an Edge Function**: your origin isn't allowed. Dev allows
  5173/127.0.0.1:5173/localhost:42101 only when `APP_ENV=development`/`local`;
  otherwise set `APP_ALLOWED_ORIGINS` (exact HTTPS origins). If the dev server port
  isn't listed (e.g., 8080), add it.
- **Captcha not shown**: `VITE_OTP_CAPTCHA_PROVIDER`/`VITE_OTP_CAPTCHA_SITE_KEY`
  (client) or `OTP_CAPTCHA_PROVIDER`/`OTP_CAPTCHA_SECRET` (function) are unset or
  mismatched.
- **Map tiles blank/broken**: `VITE_MAP_TILE_URL` unset/invalid, or its host is not
  allowed by the CSP `img-src` in `vercel.json`.
- **E2E skipped/failing**: missing test secrets (`E2E_SUPABASE_URL`,
  `E2E_SUPABASE_ANON_KEY`, `E2E_TEST_*`, `E2E_SERVICE_ROLE_KEY`, DB connection) or
  the test project isn't migrated/seeded.

## Security notes

- The service-role key is **server-side only** (Edge Functions / seed script) — never
  in the browser or committed. RLS protects table access for `authenticated`/`anon`.
- Never commit `.env`, linked-project metadata, CLI state (`supabase/.temp/`), or
  credentials. Rotate any key that has been exposed.
- `delete-account` does not trust a `user_id` from the body (JWT-derived identity, no
  IDOR); storage objects are removed before the auth user.
