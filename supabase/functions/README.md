# Synly Supabase Functions and Database

## Database source of truth

The checked-in SQL under `supabase/migrations/` is the source of truth for database schema, RLS, Storage policies, and database functions. Do not make undocumented schema changes only through a live SQL editor. All changes must be represented by an ordered migration before they are applied to a shared project.

Before applying migrations to a live project, confirm that the target project is the intended environment and that a current backup exists. Apply migrations in timestamp order using the Supabase migration workflow configured for this repository, then verify the recorded migration history and inspect the affected policies/functions. Never apply an unreviewed migration directly to production. This repository currently includes OTP recovery, phone validation, sensitive-column guards, and vendor-document review migrations; review the application schema/function dependencies before promoting to a new or empty Supabase project.

## Password recovery Edge Function secrets

Add these names in **Supabase → Edge Functions → Secrets**. Never add the service-role key to browser variables or commit secret values.

- `SUPABASE_URL` — project URL, e.g. `https://<project-ref>.supabase.co`.
- `SUPABASE_SERVICE_ROLE_KEY` — service-role/secret key; server-side only.
- `OTP_HASH_SECRET` — unique, high-entropy random secret used to hash OTPs and reset tokens.
- `APP_ALLOWED_ORIGINS` — comma-separated exact HTTPS origins for production/preview, no paths, queries, or credentials. Production CORS uses this list only.
- `APP_ENV` — set to `development` or `local` only for non-production previews; only these explicit values add the three local preview origins automatically.
- `OTP_IP_RATE_LIMIT_PER_HOUR` — optional per-IP OTP request limit (default `30`, range `1`–`1000`).
- `OTP_IP_COOLDOWN_SECONDS` — optional minimum interval between requests from an IP (default `3`, range `0`–`3600`). IPs are extracted from `cf-connecting-ip`, then the first `x-forwarded-for` value, validated, and stored only as an HMAC. Requests without a valid address header fail closed with `503`; ensure the deployed gateway supplies one.
- Optional CAPTCHA: set both `OTP_CAPTCHA_PROVIDER` (`turnstile`, `hcaptcha`, or `recaptcha`) and `OTP_CAPTCHA_SECRET`. Once enabled, `send-otp` requires `captchaToken` in the request body and rejects missing/invalid tokens. Configure the matching public site key in the app build as `VITE_OTP_CAPTCHA_PROVIDER` and `VITE_OTP_CAPTCHA_SITE_KEY`.
- WhatsApp Cloud API: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE`, and `WHATSAPP_OTP_TEMPLATE_AR`; the templates should have language codes `en` and `ar` and a body placeholder for the OTP. Optional `WHATSAPP_OTP_BUTTON_SUB_TYPE` supports `copy_code` or `url` buttons with the OTP parameter.
- Twilio SMS: `SMS_PROVIDER_SID`, `SMS_PROVIDER_TOKEN`, and `SMS_FROM_NUMBER` (E.164 sender number).

Local origins `http://localhost:5173`, `http://127.0.0.1:5173`, and `http://localhost:42101` are added only when `APP_ENV` is exactly `development` or `local`. In production, set `APP_ENV=production` (or omit it) and configure every exact HTTPS origin in `APP_ALLOWED_ORIGINS`; wildcard origins are not accepted. Explicit entries in `APP_ALLOWED_ORIGINS` remain the only production allowlist.

`send-otp` checks the hash secret and selected delivery provider configuration before returning an accepted response. It does not expose OTPs, secrets, IPs, or provider response bodies in responses or logs. Unknown numbers receive the generic accepted response to reduce account enumeration. OTP records and reset tokens are stored as hashes; verification is single-use and limited to five attempts. The send rate limit is enforced by phone and HMAC-IP through the service-role-only `reserve_password_reset_otp_ip` RPC. The IP-limit table, RPC, and cleanup RPC were created in the connected Supabase project; set up the same schema through the approved database workflow in other environments. Schedule `cleanup_password_reset_ip_limits()` periodically with service-role credentials to remove stale HMAC rows. No `pg_cron` schedule is assumed or silently installed.

Keep `OTP_HASH_SECRET` consistent across `send-otp`, `verify-otp`, and `reset-password`. If the OTP hash/HMAC format or secret changes, deploy `send-otp` and `verify-otp` together (and deploy `reset-password` with the same secret) so stored hashes and token checks remain compatible.

## Transactional email (`send-email` Edge Function)

`POST /functions/v1/send-email` sends a single email through Resend. It requires a valid end-user JWT (`supabase/config.toml` sets `verify_jwt = true`; the function also calls `auth.getUser()`), so identity comes only from the token and the request body never carries a user id (no IDOR).

Secrets, set in **Supabase → Edge Functions → Secrets** (or `supabase secrets set`):

- `RESEND_API_KEY` — Resend API key (`re_...`). Server-side only; never a `VITE_*` variable and never committed.
- `RESEND_FROM_EMAIL` — verified sender, e.g. `Acme <no-reply@example.com>`; the sender domain must be verified in Resend.

Deploy:

```bash
supabase secrets set RESEND_API_KEY=<resend-api-key> RESEND_FROM_EMAIL=<sender-email>
supabase functions deploy send-email
```

Request body (JSON, one recipient per request; unknown fields are ignored):

```json
{ "to": "customer@example.com", "subject": "Your order is confirmed", "text": "Thanks for your order." }
```

`html` may replace or accompany `text`. A Resend template can be sent with either an id string or an object:

```json
{ "to": "customer@example.com", "subject": "Welcome", "template": { "id": "welcome_email", "variables": { "NAME": "Ada" } } }
```

When a template is used, `text`/`html` must not be provided (Resend rejects that combination); the validator drops empty placeholders in that case. `locale` is optional and must be `"en"` or `"ar"`; it is forwarded as a Resend tag.

Responses: `200 {"ok":true,"id":"<resend-id>"}` on success; `400 code:"invalid_request"` with a safe validation message; `503` when server secrets are missing/invalid; `502 code:"resend_error"` with a generic message when Resend rejects the request or the network call fails. The function logs only the HTTP status and a sanitized provider code — never the API key, request body, or full Resend body.

This is an authenticated sender endpoint: callers should only send to recipients they are authorized to contact. Abuse controls are the caller's responsibility unless you add rate limiting. Email contents must not include credentials, one-time codes, or other secrets; use the dedicated auth/OTP flows for those.

## GitHub Actions build variables

Add these repository **Actions Variables** for the production build:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable/anon client key only; never the service-role key)
- `VITE_MAP_TILE_URL` (licensed/self-hosted tile endpoint appropriate for deployment)
- `VITE_MAP_TILE_ATTRIBUTION` (provider-required attribution)
- Optional CAPTCHA public settings: `VITE_OTP_CAPTCHA_PROVIDER` and `VITE_OTP_CAPTCHA_SITE_KEY` (must match the Edge Function provider)
- Optional Sentry client DSN: `VITE_SENTRY_DSN` (leave unset to keep Sentry disabled); `VITE_SENTRY_RELEASE` when CI needs a fixed release

The production `Content-Security-Policy` in `vercel.json` permits common OSM, Mapbox, Carto, MapTiler, and Esri tile hosts. For any other licensed provider, add the exact hostname (or the narrowest necessary subdomain wildcard) from `VITE_MAP_TILE_URL` to `img-src` in `vercel.json`; Vercel's static headers do not automatically derive CSP from Vite build variables. Keep the host HTTPS and retain the provider-required attribution. If enabling CAPTCHA, preserve the configured provider's script, frame, and connect hosts in the matching CSP directives.

The CI audit currently reports known production dependency advisories but is temporarily non-blocking while they are remediated. Keep typecheck, lint, and build as required gates and remove that exception once the audit is clean.

## Supabase deployment cautions

Use separate Supabase projects for development/staging and production. Confirm the project is active before applying migrations or deploying functions. Do not use test-account creation or seeding functions in a production project; remove any deployed `seed-test-accounts` function and its credentials before production launch. Edge Functions containing privileged operations must use the service-role key only server-side and validate caller identity/authorization explicitly.

## Verification (Edge Function type-check)

Run `pnpm verify:functions` to type-check every Supabase Edge Function
entrypoint (`send-otp`, `verify-otp`, `reset-password`, `delete-account`,
`cleanup-verification-docs`, `send-email`), `send-email/validation.ts`, and
`supabase/functions/_shared/http.ts` with `deno check` (Deno/Edge runtime). Requires Deno (install via
<https://deno.land/install>, or the CI `denoland/setup-deno` step); CI enforces
it in the `edge-and-worker-verify` job. Locally the script clean-skips when deno
is absent unless `FORCE_DENO_CHECK=1`.

## Application schema and RPC inventory

`20261120000000_core_schema.sql` is the inferred application baseline for `profiles`, `user_preferences`, `vehicles`, `emergency_contacts`, `service_centers`, service-center hours/payment/social data, `catalog_items`, `orders`, `order_items`, `service_requests`, `request_offers`, and `notifications`. Later migrations add verification documents and password-recovery records. The baseline uses the field names selected or written by `src/` and `supabase/functions/`; review it against the actual target project before applying it where pre-existing tables may already have a different shape.

The client RPC contracts are defined in `20261129000000_application_rpcs.sql`:

| RPC | Client arguments | Result | Authorization |
| --- | --- | --- | --- |
| `create_catalog_order` | `p_service_center_id uuid`, `p_items jsonb` (`[{item_id,quantity}]`) | order UUID | Authenticated customer; current prices/stock are read and locked server-side |
| `transition_catalog_order` | `p_order_id uuid`, `p_to_status text` | order UUID | Owning center for accept/reject/fulfill; customer for pending cancellation |
| `search_nearby_centers` | latitude/longitude, radius km, optional service type, open-now flag, query | rows with center fields and `distance_km` | Authenticated; only approved centers |
| `create_service_request` | request type, urgency, description, coordinates, optional address/vehicle/schedule/center | request UUID | Authenticated customer; vehicle ownership checked |
| `submit_request_offer` | request UUID, price, optional message/ETA, currency | offer UUID | Owner of an approved online center; request availability/radius checked |
| `accept_request_offer` | offer UUID | request UUID | Request's customer |
| `decline_service_request` | request UUID | declined-offer UUID | Owner of an approved center |
| `cancel_service_request` | request UUID | request UUID | Request's customer; pending/offered only |
| `transition_service_request` | request UUID, `in_progress` or `completed` | request UUID | Assigned approved center; valid sequential transition only |

`search_nearby_centers.open_now` currently reflects the application's `service_centers.is_online` availability field: the checked-in schema stores business hours only as free-form `hours_text`, so it cannot derive clock-time opening hours reliably. Request discovery uses the owner's `user_preferences.alert_radius_km` (25 km when unset). These are deliberate data-contract boundaries, not claims that free-form opening-hour text is parsed.

All application functions above revoke execution from `PUBLIC` and `anon` and grant `authenticated`; each function performs its own caller and ownership checks. `get_catalog_order_customer_details(p_order_ids uuid[])` returns only customer display names and E.164 phones for orders owned by the authenticated center. `get_service_center_dashboard_stats(p_service_center_id uuid)` returns exact active/completed counts and completed earnings for the authenticated center. Server-only RPCs are `reserve_password_reset_otp(p_phone_e164 text) -> boolean`, `consume_password_reset_otp(p_phone_e164 text,p_candidate_hash text) -> boolean`, `revoke_user_sessions(p_user_id uuid) -> void`, and `cleanup_password_recovery_records() -> bigint`; only `service_role` may execute them. `review_vendor_verification(p_document_id uuid,p_status text,p_notes text) -> void` is granted to authenticated users but independently verifies the caller is an admin. `service_role` remains server-side only. OTP cleanup is not scheduled by a migration. Recommended operation: invoke `cleanup_password_recovery_records()` every 15 minutes from a trusted scheduler using `service_role` credentials, never from browser code; the function removes expired or consumed recovery rows and old rate-limit reservations.

## Verification documents and orphan cleanup

The `verification-docs` bucket is private, limits files to 5 MiB and JPEG/PNG/PDF, and permits vendor-owned uploads only. The database limits each vendor to three submissions per document type. The UI mirrors those limits, but the bucket policies and database trigger are authoritative.

`list_orphan_verification_document_paths()` returns only bucket object paths older than 24 hours without a matching `verification_documents.storage_path` row. It is executable only by `service_role`. The `cleanup-verification-docs` Edge Function calls that SQL helper and removes the objects through the Storage API (do not delete rows directly from `storage.objects`). Invoke the function periodically from a trusted server-side scheduler, for example hourly, with the service-role key as its bearer token; never call it from browser code. No schedule is installed automatically.

## Account deletion (`delete-account` Edge Function)

`POST /functions/v1/delete-account` permanently deletes the authenticated account. It is registered in `supabase/config.toml` with `verify_jwt = true`, and the function additionally re-verifies the caller via `supabase.auth.getUser()` — identity comes **only** from the JWT; the request body is never trusted for identity (no `user_id` parameter, no IDOR).

Order of operations (service-role only, server-side): list the caller's `verification_documents.storage_path` values, remove those objects from the private `verification-docs` bucket via the Storage API, then delete the auth user. `ON DELETE CASCADE` removes `profiles`, `vehicles`, `emergency_contacts`, `service_requests`, `orders`/`order_items`, verification rows, support requests, and deletion-request rows. The client (`AccountDataPanel`) calls it with no body, then signs out and redirects to `/login`. It is invoked directly by the user (not by a scheduler); no cron is required.

Related migration: `20261204000000_account_support_and_deletion.sql` creates `support_requests` (owner-only RLS, used by `/support` and export) and `account_deletion_requests` (owner-only RLS, one pending request per user, used by export and the profile status view). Export (`account-data-service.ts`) no longer aborts when an optional verification file is unavailable — it returns `fileDataUrl: null` with `storageError` so the JSON export is always produced.

## Verification

Run repository checks (`pnpm typecheck`, `pnpm lint`, and `pnpm build`) and inspect the project's migration history after applying changes. Exercise RLS with owner, unrelated authenticated user, admin, anon, and service-role test identities. Storage checks must verify the bucket is private and that signed URLs expire as expected.

For Wave 3, the IP-limit table, RPC, and cleanup RPC were created in the connected Supabase project. For other environments, add them using the approved Supabase database workflow and verify the RLS/grants and service-role-only function access before enabling `send-otp`. Earlier baseline and application RPC migrations still require comparison against the intended project's actual schema; validate the full migration chain, PostGIS availability/schema, constraints, policies, trigger behavior, and RPC calls in a disposable project before production promotion.

## Application secrets

Do not commit `.env` files, linked project metadata, CLI state, or credentials. `supabase/.temp/` is ignored by Git.
