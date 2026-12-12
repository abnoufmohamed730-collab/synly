-- Phase 1 (high-scale readiness): composite + partial indexes for hot filters/sorts.
-- All statements are idempotent (IF NOT EXISTS) and safe to re-run / re-push.
-- Column names follow the live schema (customer_id, service_center_id, verification_status, etc.).

-- A customer's requests filtered by status, newest first (my-requests / vendor queues).
CREATE INDEX IF NOT EXISTS service_requests_customer_status_created_idx
  ON public.service_requests (customer_id, status, created_at DESC);

-- Offers for a request filtered by status, newest first (offer board / accept flow).
CREATE INDEX IF NOT EXISTS request_offers_request_status_created_idx
  ON public.request_offers (request_id, status, created_at DESC);

-- Offers for a center filtered by status, newest first (vendor offer queue).
CREATE INDEX IF NOT EXISTS request_offers_center_status_created_idx
  ON public.request_offers (service_center_id, status, created_at DESC);

-- Orders for a center filtered by status, newest first (vendor / center order queue).
CREATE INDEX IF NOT EXISTS orders_center_status_created_idx
  ON public.orders (service_center_id, status, created_at DESC);

-- Partial index: open, approved centers by service_type (nearby / available-center
-- lookups) — narrows before the PostGIS ST_DWithin scan. service_centers already
-- has GIST(location) and (verification_status, is_online); this targets the
-- "online + approved" slice.
CREATE INDEX IF NOT EXISTS service_centers_open_approved_type_idx
  ON public.service_centers (service_type)
  WHERE is_online AND verification_status = 'approved';
