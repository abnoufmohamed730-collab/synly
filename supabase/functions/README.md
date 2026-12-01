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

## Verification

Run repository checks (`pnpm typecheck`, `pnpm lint`, and `pnpm build`) and inspect the project's migration history after applying changes. Exercise RLS with owner, unrelated authenticated user, admin, anon, and service-role test identities. Storage checks must verify the bucket is private and that signed URLs expire as expected.

The Supabase database was unavailable for this change, so the new baseline and RPC migrations have not been applied or validated against a live schema. Treat the baseline as an application-derived starting point until compared to the intended project's actual schema; validate the migration chain, PostGIS availability/schema, constraints, policies, trigger behavior, and RPC calls in a disposable Supabase project before promotion.

## Application secrets

Do not commit `.env` files, linked project metadata, CLI state, or credentials. `supabase/.temp/` is ignored by Git.
