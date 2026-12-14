-- Live-tracking RPC hardening (new migration; does not modify applied migrations).
--
-- 1) Least-privilege grants: scope the live/request RPCs to `authenticated` (and
--    `service_role` for server-side use), revoking the default PUBLIC/anon execute.
-- 2) PIN brute-force throttling: attempt counter + temporary lock + expiry on the
--    4-digit completion PIN, with rotation-aware `ensure_request_pin` and a clean
--    reset on legitimate completion.
-- 3) Telemetry range validation in `provider_update_live_location`
--    (heading 0..359, non-negative speed/ETA/distance) with clear errors.

-- 1) Attempt tracking / lockout / rotation columns on the verification codes.
ALTER TABLE public.order_verification_codes
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS rotated_at timestamptz;

-- 2) Least-privilege execute grants for the live/request RPCs (revoke PUBLIC/anon,
--    grant to authenticated + service_role). Resolves signatures via catalog so the
--    grants are correct even for overloaded/defaulted arguments.
DO $$
DECLARE
  r record;
  fn_names text[] := ARRAY[
    'accept_request_offer',
    'submit_request_offer',
    'cancel_service_request',
    'cancel_service_request_by_provider',
    'transition_service_request',
    'complete_service_request_with_pin',
    'provider_update_live_location',
    'send_order_message',
    'mark_order_messages_read',
    'submit_order_rating',
    'reorder_service_request',
    'create_service_request',
    'ensure_request_pin'
  ];
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname = ANY(fn_names)
  LOOP
    EXECUTE format(
      'REVOKE ALL ON FUNCTION public.%I(%s) FROM PUBLIC, anon',
      r.proname, pg_get_function_identity_arguments(r.oid)
    );
    EXECUTE format(
      'GRANT EXECUTE ON FUNCTION public.%I(%s) TO authenticated, service_role',
      r.proname, pg_get_function_identity_arguments(r.oid)
    );
  END LOOP;
END;
$$;

-- 3) Hardened completion PIN: lock after N wrong guesses, expire stale codes,
--    and reset attempts/lock on a legitimate completion (existing side effects kept).
CREATE OR REPLACE FUNCTION public.complete_service_request_with_pin(
  p_request_id uuid,
  p_pin text,
  p_reason_code text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_center_id uuid;
  v_request public.service_requests%ROWTYPE;
  v_code public.order_verification_codes%ROWTYPE;
  v_max_attempts constant integer := 5;
  v_lock interval := interval '15 minutes';
  v_ttl interval := interval '30 minutes';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT c.id INTO v_center_id
  FROM public.service_centers c
  WHERE c.owner_id = auth.uid() AND c.verification_status = 'approved';

  IF v_center_id IS NULL THEN
    RAISE EXCEPTION 'Approved service center required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.assigned_center_id <> v_center_id THEN
    RAISE EXCEPTION 'Only the assigned service center can complete this request' USING ERRCODE = '42501';
  END IF;
  IF v_request.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Request is not in progress';
  END IF;

  SELECT * INTO v_code
  FROM public.order_verification_codes
  WHERE entity_type = 'service_request'
    AND entity_id = p_request_id
    AND consumed_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No active verification code';
  END IF;

  -- Expiry: a stale code must be rotated via ensure_request_pin.
  IF v_code.created_at < now() - v_ttl THEN
    RAISE EXCEPTION 'Verification code expired';
  END IF;

  -- Temporary lock after too many wrong guesses.
  IF v_code.locked_until IS NOT NULL AND v_code.locked_until > now() THEN
    RAISE EXCEPTION 'Too many incorrect attempts. Please wait before trying again.';
  END IF;

  IF v_code.pin <> p_pin THEN
    UPDATE public.order_verification_codes
    SET attempts = attempts + 1,
        locked_until = CASE WHEN attempts + 1 >= v_max_attempts THEN now() + v_lock ELSE locked_until END
    WHERE id = v_code.id;
    RAISE EXCEPTION 'Invalid verification code';
  END IF;

  -- Success: clear attempts/lock, consume the code, and complete (existing side effects).
  UPDATE public.order_verification_codes
  SET attempts = 0, locked_until = NULL, consumed_at = now()
  WHERE id = v_code.id;

  UPDATE public.service_requests
  SET status = 'completed', updated_at = now()
  WHERE id = p_request_id AND status = 'in_progress';

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    p_request_id, auth.uid(), v_request.status, 'completed',
    jsonb_build_object(
      'event', 'completion_verified',
      'reason_code', p_reason_code,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )
  );

  INSERT INTO public.live_order_updates (
    entity_type, entity_id, provider_id, status, reason_code, note
  )
  VALUES (
    'service_request', p_request_id, v_center_id, 'completed',
    p_reason_code, NULLIF(btrim(COALESCE(p_note, '')), '')
  );

  RETURN p_request_id;
END;
$$;

-- 4) Hardened ensure_request_pin: don't hand back expired/locked codes, rotate
--    expired PINs, and throttle rapid rotation loops.
CREATE OR REPLACE FUNCTION public.ensure_request_pin(p_request_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_center_id uuid;
  v_request public.service_requests%ROWTYPE;
  v_code public.order_verification_codes%ROWTYPE;
  v_pin text;
  v_ttl interval := interval '30 minutes';
  v_cooldown interval := interval '60 seconds';
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT c.id INTO v_center_id
  FROM public.service_centers c
  WHERE c.owner_id = auth.uid() AND c.verification_status = 'approved';

  IF v_center_id IS NULL THEN
    RAISE EXCEPTION 'Approved service center required' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.assigned_center_id <> v_center_id THEN
    RAISE EXCEPTION 'Only the assigned service center can access this request' USING ERRCODE = '42501';
  END IF;
  IF v_request.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'Request is not active';
  END IF;

  -- Reuse a fresh, unlocked, unconsumed PIN.
  SELECT * INTO v_code
  FROM public.order_verification_codes
  WHERE entity_type = 'service_request'
    AND entity_id = p_request_id
    AND consumed_at IS NULL
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_code.locked_until IS NOT NULL AND v_code.locked_until > now() THEN
      RAISE EXCEPTION 'Too many incorrect attempts. Please wait before trying again.';
    END IF;
    IF v_code.created_at < now() - v_ttl THEN
      -- Expired: rotate instead of returning a stale PIN.
      v_pin := lpad((floor(random() * 9000 + 1000))::text, 4, '0');
      UPDATE public.order_verification_codes
      SET pin = v_pin, consumed_at = NULL, created_at = now(),
          attempts = 0, locked_until = NULL, rotated_at = now()
      WHERE id = v_code.id
      RETURNING pin INTO v_pin;
      RETURN v_pin;
    END IF;
    RETURN v_code.pin;
  END IF;

  -- No unconsumed PIN: rotate (re-activate the existing row or insert), with a cooldown.
  SELECT * INTO v_code
  FROM public.order_verification_codes
  WHERE entity_type = 'service_request' AND entity_id = p_request_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND AND v_code.rotated_at IS NOT NULL AND v_code.rotated_at > now() - v_cooldown THEN
    RAISE EXCEPTION 'Please wait before requesting a new code.';
  END IF;

  v_pin := lpad((floor(random() * 9000 + 1000))::text, 4, '0');

  IF FOUND THEN
    UPDATE public.order_verification_codes
    SET pin = v_pin, consumed_at = NULL, created_at = now(),
        attempts = 0, locked_until = NULL, rotated_at = now()
    WHERE id = v_code.id
    RETURNING pin INTO v_pin;
    RETURN v_pin;
  END IF;

  INSERT INTO public.order_verification_codes (entity_type, entity_id, pin, rotated_at)
  VALUES ('service_request', p_request_id, v_pin, now())
  RETURNING pin INTO v_pin;

  RETURN v_pin;
END;
$$;

-- 5) Telemetry range validation in provider_update_live_location
--    (heading 0..359, non-negative speed/ETA/distance). Clear errors so the
--    client can surface them; the coordinate check above is preserved.
CREATE OR REPLACE FUNCTION public.provider_update_live_location(
  p_entity_type text,
  p_entity_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_heading integer DEFAULT NULL,
  p_speed numeric DEFAULT NULL,
  p_eta_minutes integer DEFAULT NULL,
  p_distance_km numeric DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_reason_code text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_center_id uuid;
  v_request public.service_requests%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_update_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_latitude IS NULL OR p_longitude IS NULL
    OR p_latitude < -90 OR p_latitude > 90
    OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'Invalid coordinates';
  END IF;

  -- Telemetry range validation (heading 0..359; non-negative speed/ETA/distance).
  IF p_heading IS NOT NULL AND (p_heading < 0 OR p_heading > 359) THEN
    RAISE EXCEPTION 'Invalid telemetry: heading must be between 0 and 359';
  END IF;
  IF p_speed IS NOT NULL AND p_speed < 0 THEN
    RAISE EXCEPTION 'Invalid telemetry: speed must be non-negative';
  END IF;
  IF p_eta_minutes IS NOT NULL AND p_eta_minutes < 0 THEN
    RAISE EXCEPTION 'Invalid telemetry: ETA must be non-negative';
  END IF;
  IF p_distance_km IS NOT NULL AND p_distance_km < 0 THEN
    RAISE EXCEPTION 'Invalid telemetry: distance must be non-negative';
  END IF;

  IF p_entity_type = 'service_request' THEN
    SELECT * INTO v_request FROM public.service_requests WHERE id = p_entity_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Request not found';
    END IF;
    SELECT c.id INTO v_center_id
    FROM public.service_centers c
    WHERE c.owner_id = auth.uid() AND c.verification_status = 'approved';
    IF v_center_id IS NULL OR v_request.assigned_center_id <> v_center_id THEN
      RAISE EXCEPTION 'Only the assigned service center can share live location' USING ERRCODE = '42501';
    END IF;
    IF v_request.status NOT IN ('accepted', 'in_progress') THEN
      RAISE EXCEPTION 'Request is not active';
    END IF;
  ELSIF p_entity_type = 'order' THEN
    SELECT * INTO v_order FROM public.orders WHERE id = p_entity_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Order not found';
    END IF;
    SELECT c.id INTO v_center_id
    FROM public.service_centers c
    WHERE c.owner_id = auth.uid() AND c.verification_status = 'approved';
    IF v_center_id IS NULL OR v_order.service_center_id <> v_center_id THEN
      RAISE EXCEPTION 'Only the order service center can share live location' USING ERRCODE = '42501';
    END IF;
    IF v_order.status NOT IN ('accepted', 'in_progress') THEN
      RAISE EXCEPTION 'Order is not active';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported entity type';
  END IF;

  INSERT INTO public.live_order_updates (
    entity_type, entity_id, provider_id, latitude, longitude, heading, speed,
    eta_minutes, distance_km, status, reason_code, note
  )
  VALUES (
    p_entity_type, p_entity_id, v_center_id, p_latitude, p_longitude, p_heading, p_speed,
    p_eta_minutes, p_distance_km, p_status, p_reason_code,
    NULLIF(btrim(COALESCE(p_note, '')), '')
  )
  RETURNING id INTO v_update_id;

  RETURN v_update_id;
END;
$$;
