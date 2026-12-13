-- Live order tracking for service requests (plus shared chat/rating data for
-- catalog orders). Adds a status-event trail, live provider updates, in-order
-- chat, 4-digit completion codes, ratings, and the RPCs used by the tracking
-- UI. Writes stay behind SECURITY DEFINER RPCs so RLS remains the boundary.

CREATE TABLE IF NOT EXISTS public.request_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  from_status text,
  to_status text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS request_status_events_request_created_idx
  ON public.request_status_events (request_id, created_at);

ALTER TABLE public.request_status_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "request_status_events_participant_read" ON public.request_status_events;
CREATE POLICY "request_status_events_participant_read"
  ON public.request_status_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.service_requests r
      WHERE r.id = request_status_events.request_id
        AND (
          r.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_centers c
            WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.user_id = auth.uid() AND p.role = 'admin'
          )
        )
    )
  );

CREATE TABLE IF NOT EXISTS public.order_status_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  from_status text,
  to_status text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_status_events_order_created_idx
  ON public.order_status_events (order_id, created_at);

ALTER TABLE public.order_status_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_status_events_participant_read" ON public.order_status_events;
CREATE POLICY "order_status_events_participant_read"
  ON public.order_status_events
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_status_events.order_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_centers c
            WHERE c.id = o.service_center_id AND c.owner_id = auth.uid()
          )
          OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.user_id = auth.uid() AND p.role = 'admin'
          )
        )
    )
  );

CREATE TABLE IF NOT EXISTS public.live_order_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('service_request', 'order')),
  entity_id uuid NOT NULL,
  provider_id uuid,
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  heading integer CHECK (heading IS NULL OR heading BETWEEN 0 AND 359),
  speed numeric(6,2),
  eta_minutes integer CHECK (eta_minutes IS NULL OR eta_minutes BETWEEN 0 AND 1440),
  distance_km numeric(6,2),
  status text,
  reason_code text,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS live_order_updates_entity_created_idx
  ON public.live_order_updates (entity_type, entity_id, created_at DESC);

ALTER TABLE public.live_order_updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "live_order_updates_participant_read" ON public.live_order_updates;
CREATE POLICY "live_order_updates_participant_read"
  ON public.live_order_updates
  FOR SELECT
  TO authenticated
  USING (
    (entity_type = 'service_request' AND EXISTS (
      SELECT 1 FROM public.service_requests r
      WHERE r.id = live_order_updates.entity_id
        AND (
          r.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
    OR
    (entity_type = 'order' AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = live_order_updates.entity_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = o.service_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
  );

CREATE TABLE IF NOT EXISTS public.order_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('service_request', 'order')),
  entity_id uuid NOT NULL,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('customer', 'provider', 'system')),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  latitude double precision CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude double precision CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS order_messages_entity_created_idx
  ON public.order_messages (entity_type, entity_id, created_at);

ALTER TABLE public.order_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_messages_participant_read" ON public.order_messages;
CREATE POLICY "order_messages_participant_read"
  ON public.order_messages
  FOR SELECT
  TO authenticated
  USING (
    (entity_type = 'service_request' AND EXISTS (
      SELECT 1 FROM public.service_requests r
      WHERE r.id = order_messages.entity_id
        AND (
          r.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
    OR
    (entity_type = 'order' AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_messages.entity_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = o.service_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
  );

CREATE TABLE IF NOT EXISTS public.order_ratings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('service_request', 'order')),
  entity_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text CHECK (comment IS NULL OR char_length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, customer_id)
);

CREATE INDEX IF NOT EXISTS order_ratings_entity_idx
  ON public.order_ratings (entity_type, entity_id);

ALTER TABLE public.order_ratings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_ratings_participant_read" ON public.order_ratings;
CREATE POLICY "order_ratings_participant_read"
  ON public.order_ratings
  FOR SELECT
  TO authenticated
  USING (
    (entity_type = 'service_request' AND EXISTS (
      SELECT 1 FROM public.service_requests r
      WHERE r.id = order_ratings.entity_id
        AND (
          r.customer_id = order_ratings.customer_id
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
    OR
    (entity_type = 'order' AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_ratings.entity_id
        AND (
          o.customer_id = order_ratings.customer_id
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = o.service_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
  );

CREATE TABLE IF NOT EXISTS public.order_verification_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('service_request', 'order')),
  entity_id uuid NOT NULL,
  pin text NOT NULL CHECK (pin ~ '^[0-9]{4}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  consumed_at timestamptz,
  UNIQUE (entity_type, entity_id)
);

ALTER TABLE public.order_verification_codes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_verification_codes_participant_read" ON public.order_verification_codes;
CREATE POLICY "order_verification_codes_participant_read"
  ON public.order_verification_codes
  FOR SELECT
  TO authenticated
  USING (
    (entity_type = 'service_request' AND EXISTS (
      SELECT 1 FROM public.service_requests r
      WHERE r.id = order_verification_codes.entity_id
        AND (
          r.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
    OR
    (entity_type = 'order' AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_verification_codes.entity_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (SELECT 1 FROM public.service_centers c WHERE c.id = o.service_center_id AND c.owner_id = auth.uid())
          OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
        )
    ))
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'live_order_updates'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_order_updates;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_messages;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'request_status_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.request_status_events;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_verification_codes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_verification_codes;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_ratings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_ratings;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_status_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.order_status_events;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'service_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.service_requests;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
  END IF;
END;
$$;

DROP FUNCTION IF EXISTS public.accept_request_offer(uuid);
CREATE OR REPLACE FUNCTION public.accept_request_offer(p_offer_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_offer public.request_offers%ROWTYPE;
  v_request public.service_requests%ROWTYPE;
  v_pin text;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_offer FROM public.request_offers WHERE id = p_offer_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Offer not found';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = v_offer.request_id FOR UPDATE;
  IF NOT FOUND
    OR v_request.customer_id <> v_user
    OR v_request.status NOT IN ('pending', 'offered')
    OR v_offer.status <> 'pending'
    OR NOT EXISTS (
      SELECT 1 FROM public.service_centers c
      WHERE c.id = v_offer.service_center_id AND c.verification_status = 'approved'
    ) THEN
    RAISE EXCEPTION 'This offer can no longer be accepted' USING ERRCODE = '42501';
  END IF;

  v_pin := lpad((floor(random() * 9000 + 1000))::text, 4, '0');

  UPDATE public.request_offers
  SET status = CASE WHEN id = p_offer_id THEN 'accepted' ELSE 'declined' END
  WHERE request_id = v_request.id AND status = 'pending';

  UPDATE public.service_requests
  SET status = 'accepted',
      assigned_center_id = v_offer.service_center_id,
      accepted_offer_id = v_offer.id,
      updated_at = now()
  WHERE id = v_request.id;

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    v_request.id, v_user, v_request.status, 'accepted',
    jsonb_build_object(
      'event', 'offer_accepted',
      'offer_id', v_offer.id,
      'service_center_id', v_offer.service_center_id
    )
  );

  INSERT INTO public.order_verification_codes (entity_type, entity_id, pin)
  VALUES ('service_request', v_request.id, v_pin)
  ON CONFLICT (entity_type, entity_id)
  DO UPDATE SET pin = EXCLUDED.pin, consumed_at = NULL, created_at = now();

  RETURN v_request.id;
END;
$$;

DROP FUNCTION IF EXISTS public.submit_request_offer(uuid, numeric, text, integer, text);
CREATE OR REPLACE FUNCTION public.submit_request_offer(
  p_request_id uuid,
  p_price numeric,
  p_message text DEFAULT NULL,
  p_estimated_arrival_minutes integer DEFAULT NULL,
  p_currency text DEFAULT 'EGP'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_center_id uuid;
  v_request public.service_requests%ROWTYPE;
  v_offer_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_price IS NULL OR p_price <= 0 THEN
    RAISE EXCEPTION 'Offer price must be greater than zero';
  END IF;
  IF upper(p_currency) <> 'EGP' THEN
    RAISE EXCEPTION 'Only EGP offers are supported';
  END IF;
  IF p_message IS NOT NULL AND char_length(p_message) > 2000 THEN
    RAISE EXCEPTION 'Offer message must be 2000 characters or fewer';
  END IF;
  IF p_estimated_arrival_minutes IS NOT NULL
    AND (p_estimated_arrival_minutes < 0 OR p_estimated_arrival_minutes > 1440) THEN
    RAISE EXCEPTION 'Estimated arrival must be between 0 and 1440 minutes';
  END IF;

  SELECT c.id INTO v_center_id
  FROM public.service_centers c
  WHERE c.owner_id = auth.uid() AND c.verification_status = 'approved' AND c.is_online;

  IF v_center_id IS NULL THEN
    RAISE EXCEPTION 'An approved, online service center is required';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND
    OR v_request.status NOT IN ('pending', 'offered')
    OR NOT public.can_current_center_view_request(p_request_id) THEN
    RAISE EXCEPTION 'This request is no longer available to your center';
  END IF;

  INSERT INTO public.request_offers (
    request_id, service_center_id, price, currency, message, estimated_arrival_minutes
  )
  VALUES (
    p_request_id, v_center_id, p_price, upper(p_currency),
    NULLIF(btrim(COALESCE(p_message, '')), ''), p_estimated_arrival_minutes
  )
  RETURNING id INTO v_offer_id;

  IF v_request.status = 'pending' THEN
    UPDATE public.service_requests SET status = 'offered' WHERE id = p_request_id;
    INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
    VALUES (
      p_request_id, auth.uid(), 'pending', 'offered',
      jsonb_build_object('event', 'offer_submitted', 'offer_id', v_offer_id, 'service_center_id', v_center_id)
    );
  END IF;

  RETURN v_offer_id;
END;
$$;

DROP FUNCTION IF EXISTS public.cancel_service_request(uuid);
CREATE OR REPLACE FUNCTION public.cancel_service_request(
  p_request_id uuid,
  p_reason_code text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request public.service_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.customer_id <> auth.uid() THEN
    RAISE EXCEPTION 'Request not found';
  END IF;
  IF v_request.status NOT IN ('pending', 'offered', 'accepted') THEN
    RAISE EXCEPTION 'This request cannot be cancelled';
  END IF;

  UPDATE public.service_requests
  SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE id = p_request_id;

  UPDATE public.request_offers
  SET status = 'declined'
  WHERE request_id = p_request_id AND status IN ('pending', 'accepted');

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    p_request_id, auth.uid(), v_request.status, 'cancelled',
    jsonb_build_object(
      'event', 'request_cancelled',
      'reason_code', p_reason_code,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )
  );

  INSERT INTO public.live_order_updates (
    entity_type, entity_id, provider_id, status, reason_code, note
  )
  VALUES (
    'service_request', p_request_id, NULL, 'cancelled',
    p_reason_code, NULLIF(btrim(COALESCE(p_note, '')), '')
  );

  RETURN p_request_id;
END;
$$;

DROP FUNCTION IF EXISTS public.cancel_service_request_by_provider(uuid, text, text);
CREATE OR REPLACE FUNCTION public.cancel_service_request_by_provider(
  p_request_id uuid,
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
    RAISE EXCEPTION 'Only the assigned service center can cancel this request' USING ERRCODE = '42501';
  END IF;
  IF v_request.status NOT IN ('accepted', 'in_progress') THEN
    RAISE EXCEPTION 'This request cannot be cancelled';
  END IF;

  UPDATE public.service_requests
  SET status = 'cancelled', cancelled_at = now(), updated_at = now()
  WHERE id = p_request_id AND status IN ('accepted', 'in_progress');

  UPDATE public.request_offers
  SET status = 'declined'
  WHERE request_id = p_request_id AND status IN ('pending', 'accepted');

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    p_request_id, auth.uid(), v_request.status, 'cancelled',
    jsonb_build_object(
      'event', 'provider_cancelled',
      'reason_code', p_reason_code,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )
  );

  INSERT INTO public.live_order_updates (
    entity_type, entity_id, provider_id, status, reason_code, note
  )
  VALUES (
    'service_request', p_request_id, v_center_id, 'cancelled',
    p_reason_code, NULLIF(btrim(COALESCE(p_note, '')), '')
  );

  RETURN p_request_id;
END;
$$;

DROP FUNCTION IF EXISTS public.transition_service_request(uuid, text);
CREATE OR REPLACE FUNCTION public.transition_service_request(
  p_request_id uuid,
  p_to_status text,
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

  IF p_to_status NOT IN ('in_progress') THEN
    RAISE EXCEPTION 'Invalid request transition; completion requires the verification code';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.assigned_center_id <> v_center_id THEN
    RAISE EXCEPTION 'Only the assigned service center can update this request' USING ERRCODE = '42501';
  END IF;

  IF v_request.status <> 'accepted' THEN
    RAISE EXCEPTION 'Invalid request status transition';
  END IF;
  UPDATE public.service_requests
  SET status = 'in_progress', updated_at = now()
  WHERE id = p_request_id AND status = 'accepted';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Request transition is not permitted' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    p_request_id, auth.uid(), v_request.status, p_to_status,
    jsonb_build_object(
      'event', 'center_status_transition',
      'service_center_id', v_center_id,
      'reason_code', p_reason_code,
      'note', NULLIF(btrim(COALESCE(p_note, '')), '')
    )
  );

  INSERT INTO public.live_order_updates (
    entity_type, entity_id, provider_id, status, reason_code, note
  )
  VALUES (
    'service_request', p_request_id, v_center_id, p_to_status,
    p_reason_code, NULLIF(btrim(COALESCE(p_note, '')), '')
  );

  RETURN p_request_id;
END;
$$;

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
  LIMIT 1;

  IF NOT FOUND OR v_code.pin <> p_pin THEN
    RAISE EXCEPTION 'Invalid verification code';
  END IF;

  UPDATE public.service_requests
  SET status = 'completed', updated_at = now()
  WHERE id = p_request_id AND status = 'in_progress';

  UPDATE public.order_verification_codes
  SET consumed_at = now()
  WHERE id = v_code.id;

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

CREATE OR REPLACE FUNCTION public.send_order_message(
  p_entity_type text,
  p_entity_id uuid,
  p_body text,
  p_latitude double precision DEFAULT NULL,
  p_longitude double precision DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_body text;
  v_sender_id uuid := auth.uid();
  v_role text;
  v_status text;
  v_message_id uuid;
BEGIN
  IF v_sender_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_body := btrim(COALESCE(p_body, ''));
  IF char_length(v_body) = 0 OR char_length(v_body) > 2000 THEN
    RAISE EXCEPTION 'Message must be between 1 and 2000 characters';
  END IF;

  IF p_entity_type = 'service_request' THEN
    SELECT CASE
      WHEN r.customer_id = v_sender_id THEN 'customer'
      WHEN EXISTS (
        SELECT 1 FROM public.service_centers c
        WHERE c.id = r.assigned_center_id AND c.owner_id = v_sender_id
      ) THEN 'provider'
      ELSE NULL
    END
    INTO v_role
    FROM public.service_requests r
    WHERE r.id = p_entity_id;

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Not a participant on this request' USING ERRCODE = '42501';
    END IF;
  ELSIF p_entity_type = 'order' THEN
    SELECT CASE
      WHEN o.customer_id = v_sender_id THEN 'customer'
      WHEN EXISTS (
        SELECT 1 FROM public.service_centers c
        WHERE c.id = o.service_center_id AND c.owner_id = v_sender_id
      ) THEN 'provider'
      ELSE NULL
    END
    INTO v_role
    FROM public.orders o
    WHERE o.id = p_entity_id;

    IF v_role IS NULL THEN
      RAISE EXCEPTION 'Not a participant on this order' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported entity type';
  END IF;

  IF p_entity_type = 'service_request' THEN
    SELECT status INTO v_status FROM public.service_requests WHERE id = p_entity_id;
  ELSE
    SELECT status INTO v_status FROM public.orders WHERE id = p_entity_id;
  END IF;

  IF v_status IS NOT NULL AND v_status IN ('completed', 'cancelled', 'fulfilled') THEN
    RAISE EXCEPTION 'This conversation is read-only after completion or cancellation' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.order_messages (entity_type, entity_id, sender_id, sender_role, body, latitude, longitude)
  VALUES (p_entity_type, p_entity_id, v_sender_id, v_role, v_body, p_latitude, p_longitude)
  RETURNING id INTO v_message_id;

  RETURN v_message_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_order_messages_read(
  p_entity_type text,
  p_entity_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_updated integer;
  v_participant boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_entity_type = 'service_request' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.service_requests r
      WHERE r.id = p_entity_id
        AND (
          r.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_centers c
            WHERE c.id = r.assigned_center_id AND c.owner_id = auth.uid()
          )
        )
    ) INTO v_participant;
  ELSIF p_entity_type = 'order' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = p_entity_id
        AND (
          o.customer_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.service_centers c
            WHERE c.id = o.service_center_id AND c.owner_id = auth.uid()
          )
        )
    ) INTO v_participant;
  END IF;

  IF NOT v_participant THEN
    RAISE EXCEPTION 'Not a participant' USING ERRCODE = '42501';
  END IF;

  UPDATE public.order_messages
  SET read_at = now()
  WHERE entity_type = p_entity_type
    AND entity_id = p_entity_id
    AND sender_id <> auth.uid()
    AND read_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_order_rating(
  p_entity_type text,
  p_entity_id uuid,
  p_rating integer,
  p_comment text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_status text;
  v_customer uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    RAISE EXCEPTION 'Rating must be between 1 and 5';
  END IF;
  IF p_comment IS NOT NULL AND char_length(p_comment) > 1000 THEN
    RAISE EXCEPTION 'Comment must be 1000 characters or fewer';
  END IF;

  IF p_entity_type = 'service_request' THEN
    SELECT status, customer_id INTO v_status, v_customer
    FROM public.service_requests WHERE id = p_entity_id;
  ELSIF p_entity_type = 'order' THEN
    SELECT status, customer_id INTO v_status, v_customer
    FROM public.orders WHERE id = p_entity_id;
  ELSE
    RAISE EXCEPTION 'Unsupported entity type';
  END IF;

  IF v_customer IS NULL OR v_customer <> auth.uid() THEN
    RAISE EXCEPTION 'Only the customer can rate this entity' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('completed', 'cancelled', 'fulfilled') THEN
    RAISE EXCEPTION 'Entity is not closed yet';
  END IF;

  INSERT INTO public.order_ratings (entity_type, entity_id, customer_id, rating, comment)
  VALUES (p_entity_type, p_entity_id, auth.uid(), p_rating, NULLIF(btrim(COALESCE(p_comment, '')), ''))
  ON CONFLICT (entity_type, entity_id, customer_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Rating already submitted';
  END IF;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reorder_service_request(p_request_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_new_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_request FROM public.service_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.customer_id <> auth.uid() THEN
    RAISE EXCEPTION 'Request not found';
  END IF;
  IF v_request.status NOT IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Only completed or cancelled requests can be reordered';
  END IF;

  INSERT INTO public.service_requests (
    customer_id, vehicle_id, request_type, urgency, description,
    latitude, longitude, address, scheduled_at, assigned_center_id
  )
  VALUES (
    v_request.customer_id, v_request.vehicle_id, v_request.request_type, v_request.urgency,
    v_request.description, v_request.latitude, v_request.longitude, v_request.address,
    NULL, NULL
  )
  RETURNING id INTO v_new_id;

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    v_new_id, auth.uid(), NULL, 'pending',
    jsonb_build_object('event', 'request_reordered', 'source_request_id', p_request_id)
  );

  RETURN v_new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_service_request(
  p_request_type text,
  p_urgency text,
  p_description text,
  p_latitude double precision,
  p_longitude double precision,
  p_address text DEFAULT NULL,
  p_vehicle_id uuid DEFAULT NULL,
  p_scheduled_at timestamptz DEFAULT NULL,
  p_assigned_center_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_request_id uuid;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = v_user AND p.role = 'user') THEN
    RAISE EXCEPTION 'Customer account required' USING ERRCODE = '42501';
  END IF;
  IF p_request_type NOT IN ('towing','battery','tire','fuel','lockout','mechanical','maintenance','spare_parts','other')
    OR p_urgency NOT IN ('normal','urgent','emergency','scheduled') THEN
    RAISE EXCEPTION 'Invalid request category or urgency';
  END IF;
  IF length(btrim(p_description)) NOT BETWEEN 5 AND 2000
    OR p_latitude NOT BETWEEN -90 AND 90
    OR p_longitude NOT BETWEEN -180 AND 180
    OR (p_address IS NOT NULL AND length(p_address) > 300) THEN
    RAISE EXCEPTION 'Invalid request details or location';
  END IF;
  IF p_scheduled_at IS NOT NULL AND p_scheduled_at <= now() THEN
    RAISE EXCEPTION 'Scheduled time must be in the future';
  END IF;
  IF p_vehicle_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.vehicles v WHERE v.id = p_vehicle_id AND v.owner_id = v_user
  ) THEN
    RAISE EXCEPTION 'Vehicle does not belong to this customer' USING ERRCODE = '42501';
  END IF;
  IF p_assigned_center_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.service_centers c
    WHERE c.id = p_assigned_center_id AND c.verification_status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Selected service center is unavailable';
  END IF;

  INSERT INTO public.service_requests (
    customer_id, vehicle_id, request_type, urgency, description,
    latitude, longitude, address, scheduled_at, assigned_center_id
  )
  VALUES (
    v_user, p_vehicle_id, p_request_type, p_urgency, btrim(p_description),
    p_latitude, p_longitude, NULLIF(btrim(p_address), ''), p_scheduled_at, p_assigned_center_id
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.request_status_events (request_id, actor_id, from_status, to_status, metadata)
  VALUES (
    v_request_id, v_user, NULL, 'pending',
    jsonb_build_object('event', 'request_created', 'request_type', p_request_type)
  );

  RETURN v_request_id;
END;
$$;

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

  SELECT * INTO v_code
  FROM public.order_verification_codes
  WHERE entity_type = 'service_request'
    AND entity_id = p_request_id
    AND consumed_at IS NULL
  LIMIT 1;

  IF FOUND THEN
    RETURN v_code.pin;
  END IF;

  SELECT * INTO v_code
  FROM public.order_verification_codes
  WHERE entity_type = 'service_request'
    AND entity_id = p_request_id
  LIMIT 1;

  v_pin := lpad((floor(random() * 9000 + 1000))::text, 4, '0');

  IF FOUND THEN
    UPDATE public.order_verification_codes
    SET pin = v_pin, consumed_at = NULL, created_at = now()
    WHERE id = v_code.id
    RETURNING pin INTO v_pin;
    RETURN v_pin;
  END IF;

  INSERT INTO public.order_verification_codes (entity_type, entity_id, pin)
  VALUES ('service_request', p_request_id, v_pin)
  RETURNING pin INTO v_pin;

  RETURN v_pin;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_request_status_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request public.service_requests%ROWTYPE;
  v_owner uuid;
  v_title text;
  v_message text;
BEGIN
  SELECT * INTO v_request FROM public.service_requests WHERE id = NEW.request_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.to_status = 'pending' THEN
    RETURN NEW;
  END IF;

  v_title := CASE NEW.to_status
    WHEN 'accepted' THEN 'Offer accepted'
    WHEN 'in_progress' THEN 'Service started'
    WHEN 'completed' THEN 'Service completed'
    WHEN 'cancelled' THEN 'Request cancelled'
    ELSE 'Request updated'
  END;

  v_message := CASE NEW.to_status
    WHEN 'accepted' THEN 'A service center has been assigned to your request.'
    WHEN 'in_progress' THEN 'Your service center has started the job.'
    WHEN 'completed' THEN 'Your service request has been completed.'
    WHEN 'cancelled' THEN 'Your service request was cancelled.'
    ELSE 'Your service request status changed.'
  END;

  INSERT INTO public.notifications (user_id, event_type, title, message, entity_type, entity_id)
  VALUES (v_request.customer_id, 'request_' || NEW.to_status, v_title, v_message, 'service_request', v_request.id);

  SELECT owner_id INTO v_owner
  FROM public.service_centers
  WHERE id = v_request.assigned_center_id;

  IF v_owner IS NOT NULL AND v_owner <> v_request.customer_id THEN
    INSERT INTO public.notifications (user_id, event_type, title, message, entity_type, entity_id)
    VALUES (v_owner, 'request_' || NEW.to_status, v_title, 'A request assigned to your center was updated.', 'service_request', v_request.id);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS request_status_event_notify ON public.request_status_events;
CREATE TRIGGER request_status_event_notify
AFTER INSERT ON public.request_status_events
FOR EACH ROW EXECUTE FUNCTION public.notify_request_status_event();