# Synly Supabase Functions and Database

## Database source of truth

The checked-in SQL under `supabase/migrations/` is the source of truth for database schema, RLS, Storage policies, and database functions. Do not make undocumented schema changes only through a live SQL editor. All changes must be represented by an ordered migration before they are applied to a shared project.

Before applying migrations to a live project, confirm that the target project is the intended environment and that a current backup exists. Apply migrations in timestamp order using the Supabase migration workflow configured for this repository, then verify the recorded migration history and inspect the affected policies/functions. Never apply an unreviewed migration directly to production. This repository currently includes OTP recovery, phone validation, sensitive-column guards, and vendor-document review migrations; review the application schema/function dependencies before promoting to a new or empty Supabase project.

## Password recovery Edge Function secrets

Add these names in **Supabase → Edge Functions → Secrets**. Never add the service-role key to browser variables or commit secret values.

- `SUPABASE_URL` — project URL, e.g. `https://<project-ref>.supabase.co`.
- `SUPABASE_SERVICE_ROLE_KEY` — service-role/secret key; server-side only.
- `OTP_HASH_SECRET` — unique, high-entropy random secret used to hash OTPs and reset tokens.
- `APP_ALLOWED_ORIGINS` — comma-separated exact HTTPS origins for production/preview, no paths, queries, or credentials.
- `APP_ENV` — `development` or `local` only for non-production previews; enables the three local preview origins.
- WhatsApp Cloud API: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_OTP_TEMPLATE`, and `WHATSAPP_OTP_TEMPLATE_AR`.
- Twilio SMS: `SMS_PROVIDER_SID`, `SMS_PROVIDER_TOKEN`, and `SMS_FROM_NUMBER` (E.164 sender number).

Local origins `http://localhost:5173`, `http://127.0.0.1:5173`, and `http://localhost:42101` are accepted only when `APP_ENV` is `development` or `local`. Production must configure the exact HTTPS origins in `APP_ALLOWED_ORIGINS`; wildcard origins are not accepted.

`send-otp` checks the hash secret and selected delivery provider configuration before returning an accepted response. It does not expose OTPs in responses or logs. Unknown numbers receive the generic accepted response to reduce account enumeration. OTP records and reset tokens are stored as hashes; verification is single-use and limited to five attempts. The OTP cleanup migration provides `cleanup_password_recovery_records()` for invocation by a trusted periodic scheduler/service-role task. No `pg_cron` schedule is assumed or silently installed.

## GitHub Actions build variables

Add these repository **Actions Variables** for the production build:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY` (publishable/anon client key only; never the service-role key)
- `VITE_MAP_TILE_URL` (licensed/self-hosted tile endpoint appropriate for deployment)

The CI audit currently reports known production dependency advisories but is temporarily non-blocking while they are remediated. Keep typecheck, lint, and build as required gates and remove that exception once the audit is clean.

## Supabase deployment cautions

Use separate Supabase projects for development/staging and production. Confirm the project is active before applying migrations or deploying functions. Do not use test-account creation or seeding functions in a production project; remove any deployed `seed-test-accounts` function and its credentials before production launch. Edge Functions containing privileged operations must use the service-role key only server-side and validate caller identity/authorization explicitly.

## Orders, catalog, and service-request RPCs

Before deploying application code to a fresh project, verify that all RPCs invoked by the client (catalog checkout/order transition, nearby-center search, service-request creation, offer submission/acceptance) exist in the migration history, have reviewed function bodies and matching schemas, and have explicit `EXECUTE` grants limited to their intended roles. Do not infer or copy production-only function definitions without verifying their source and dependent schema.

## Verification

Run repository checks (`pnpm typecheck`, `pnpm lint`, and `pnpm build`) and inspect `supabase migration list`/the project's migration history after applying changes. Exercise RLS with owner, unrelated authenticated user, admin, anon, and service-role test identities. Storage checks must verify the bucket is private and that signed URLs expire as expected.

The Supabase database was unavailable during this change, so migrations have not been applied or validated against a live schema. In particular, the full baseline schema and existing order/request RPC definitions must be recovered and committed before claiming a fresh-project migration chain is complete.

## Application secrets

Do not commit `.env` files, linked project metadata, CLI state, or credentials. `supabase/.temp/` is ignored by Git.
}
