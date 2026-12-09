-- Security hardening, auth-trigger idempotency, and schema-drift cleanup.
--
-- This is a NEW migration: no applied migration is edited.
-- Privileges, default ACLs, trigger functions, legacy overloads, and the
-- duplicate foreign key are reconciled with the definitions in earlier migrations.

-- ---------------------------------------------------------------------------
-- 1) Table privileges: restore the exact grants from earlier migrations and
--    remove excessive TRUNCATE/REFERENCES/TRIGGER/MAINTAIN/DELETE/INSERT/UPDATE
--    privileges from anon/authenticated. service_role is intentionally untouched.
-- ---------------------------------------------------------------------------

-- verification_documents: authenticated keeps SELECT, INSERT (20261125000000).
-- anon loses all privileges (previously had table-level TRUNCATE/REFERENCES/
-- TRIGGER/MAINTAIN). service_role retains its existing grants.
REVOKE ALL ON TABLE public.verification_documents FROM anon;
GRANT SELECT, INSERT ON public.verification_documents TO authenticated;

-- catalog_items: SELECT, INSERT, UPDATE (20261120000000).
REVOKE ALL ON TABLE public.catalog_items FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.catalog_items TO authenticated;

-- notifications: SELECT, UPDATE (20261120000000); the column-level
-- UPDATE(read_at) grant from 20261130000000 is subsumed by table-level UPDATE.
REVOKE ALL ON TABLE public.notifications FROM anon, authenticated;
GRANT SELECT, UPDATE ON public.notifications TO authenticated;

-- order_items: SELECT (20261120000000).
REVOKE ALL ON TABLE public.order_items FROM anon, authenticated;
GRANT SELECT ON public.order_items TO authenticated;

-- orders: SELECT (20261120000000).
REVOKE ALL ON TABLE public.orders FROM anon, authenticated;
GRANT SELECT ON public.orders TO authenticated;

-- ---------------------------------------------------------------------------
-- 2) Default privileges: do not hand TRUNCATE/REFERENCES/TRIGGER to
--    anon/authenticated for future tables created in public.
-- ---------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Auth triggers: make both signup handlers idempotent and safe.
--    - profiles / user_preferences inserts use ON CONFLICT DO NOTHING.
--    - emergency_contacts is inserted only when name AND phone_e164 are
--      non-null/non-empty (both columns are NOT NULL).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role public.app_role;
  v_metadata jsonb;
  v_vehicle jsonb;
  v_contact jsonb;
  v_center jsonb;
  v_center_id uuid;
  v_payment text;
  v_platform text;
  v_url text;
BEGIN
  v_metadata := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_role := CASE
    WHEN v_metadata ->> 'role' = 'vendor' THEN 'vendor'::public.app_role
    ELSE 'user'::public.app_role
  END;

  INSERT INTO public.profiles (user_id, role, display_name, phone_e164, locale)
  VALUES (
    NEW.id,
    v_role,
    COALESCE(NULLIF(v_metadata ->> 'display_name', ''), split_part(NEW.email, '@', 1)),
    NULLIF(COALESCE(v_metadata ->> 'phone_e164', v_metadata ->> 'phone'), ''),
    COALESCE(NULLIF(v_metadata ->> 'locale', ''), 'en')
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id, locale)
  VALUES (NEW.id, COALESCE(NULLIF(v_metadata ->> 'locale', ''), 'en'))
  ON CONFLICT (user_id) DO NOTHING;

  v_vehicle := v_metadata -> 'vehicle';
  IF v_role = 'user'
     AND jsonb_typeof(v_vehicle) = 'object'
     AND NULLIF(v_vehicle ->> 'model', '') IS NOT NULL
     AND NULLIF(v_vehicle ->> 'plate_number', '') IS NOT NULL THEN
    INSERT INTO public.vehicles (owner_id, model, year, plate_number, transmission, fuel_type)
    VALUES (
      NEW.id,
      v_vehicle ->> 'model',
      CASE
        WHEN v_vehicle ->> 'year' ~ '^[0-9]{4}$' THEN (v_vehicle ->> 'year')::integer
        ELSE NULL
      END,
      v_vehicle ->> 'plate_number',
      NULLIF(v_vehicle ->> 'transmission', ''),
      NULLIF(v_vehicle ->> 'fuel_type', '')
    );
  END IF;

  v_contact := v_metadata -> 'emergency_contact';
  IF v_role = 'user'
     AND jsonb_typeof(v_contact) = 'object'
     AND NULLIF(TRIM(v_contact ->> 'name'), '') IS NOT NULL
     AND NULLIF(TRIM(v_contact ->> 'phone_e164'), '') IS NOT NULL THEN
    INSERT INTO public.emergency_contacts (owner_id, name, phone_e164)
    VALUES (NEW.id, v_contact ->> 'name', v_contact ->> 'phone_e164');
  END IF;

  v_center := v_metadata -> 'service_center';
  IF v_role = 'vendor'
     AND jsonb_typeof(v_center) = 'object'
     AND NULLIF(v_center ->> 'name', '') IS NOT NULL
     AND NULLIF(v_center ->> 'service_type', '') IS NOT NULL
     AND (v_center ->> 'latitude') ~ '^-?[0-9]+(\.[0-9]+)?$'
     AND (v_center ->> 'longitude') ~ '^-?[0-9]+(\.[0-9]+)?$'
     AND (v_center ->> 'latitude')::double precision BETWEEN -90 AND 90
     AND (v_center ->> 'longitude')::double precision BETWEEN -180 AND 180 THEN
    INSERT INTO public.service_centers (
      owner_id, name, service_type, phone_e164, emergency_phone_e164,
      latitude, longitude, address
    )
    VALUES (
      NEW.id,
      v_center ->> 'name',
      v_center ->> 'service_type',
      NULLIF(v_center ->> 'phone_e164', ''),
      NULLIF(v_center ->> 'emergency_phone_e164', ''),
      (v_center ->> 'latitude')::double precision,
      (v_center ->> 'longitude')::double precision,
      NULLIF(v_center ->> 'address', '')
    )
    RETURNING id INTO v_center_id;

    INSERT INTO public.service_center_hours (service_center_id, weekday, hours_text)
    SELECT v_center_id, day_number, COALESCE(NULLIF(v_center ->> 'hours_text', ''), '')
    FROM generate_series(0, 6) AS day_number;

    IF jsonb_typeof(v_center -> 'payment_methods') = 'array' THEN
      FOR v_payment IN
        SELECT jsonb_array_elements_text(v_center -> 'payment_methods')
      LOOP
        INSERT INTO public.service_center_payment_methods (service_center_id, method)
        VALUES (v_center_id, v_payment)
        ON CONFLICT DO NOTHING;
      END LOOP;
    END IF;

    IF jsonb_typeof(v_center -> 'social_links') = 'object' THEN
      FOR v_platform, v_url IN
        SELECT key, value
        FROM jsonb_each_text(v_center -> 'social_links')
        WHERE value <> ''
      LOOP
        INSERT INTO public.service_center_social_links (service_center_id, platform, url)
        VALUES (v_center_id, v_platform, v_url)
        ON CONFLICT DO NOTHING;
      END LOOP;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_synly_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_role text;
  v_center jsonb;
  v_vehicle jsonb;
  v_contact jsonb;
  v_center_id uuid;
BEGIN
  v_role := CASE
    WHEN v_meta ->> 'role' = 'vendor' THEN 'vendor'
    ELSE 'user'
  END;

  INSERT INTO public.profiles (user_id, role, display_name, phone_e164, locale)
  VALUES (
    NEW.id,
    v_role,
    COALESCE(v_meta ->> 'display_name', ''),
    NULLIF(v_meta ->> 'phone_e164', ''),
    CASE WHEN v_meta ->> 'locale' = 'ar' THEN 'ar' ELSE 'en' END
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  IF v_role = 'user' THEN
    v_vehicle := v_meta -> 'vehicle';
    v_contact := v_meta -> 'emergency_contact';

    IF v_vehicle IS NOT NULL THEN
      INSERT INTO public.vehicles (
        owner_id, model, year, plate_number, transmission, fuel_type
      )
      VALUES (
        NEW.id,
        COALESCE(v_vehicle ->> 'model', ''),
        NULLIF(v_vehicle ->> 'year', '')::integer,
        COALESCE(v_vehicle ->> 'plate_number', ''),
        v_vehicle ->> 'transmission',
        v_vehicle ->> 'fuel_type'
      );
    END IF;

    IF v_contact IS NOT NULL
       AND NULLIF(TRIM(v_contact ->> 'name'), '') IS NOT NULL
       AND NULLIF(TRIM(v_contact ->> 'phone_e164'), '') IS NOT NULL THEN
      INSERT INTO public.emergency_contacts (owner_id, name, phone_e164)
      VALUES (NEW.id, v_contact ->> 'name', v_contact ->> 'phone_e164');
    END IF;
  ELSE
    v_center := v_meta -> 'service_center';
    IF v_center IS NOT NULL
       AND NULLIF(v_center ->> 'latitude', '') IS NOT NULL
       AND NULLIF(v_center ->> 'longitude', '') IS NOT NULL THEN
      INSERT INTO public.service_centers (
        owner_id, name, service_type, phone_e164, emergency_phone_e164,
        latitude, longitude, address
      )
      VALUES (
        NEW.id,
        COALESCE(v_center ->> 'name', ''),
        COALESCE(v_center ->> 'service_type', ''),
        v_center ->> 'phone_e164',
        v_center ->> 'emergency_phone_e164',
        (v_center ->> 'latitude')::double precision,
        (v_center ->> 'longitude')::double precision,
        COALESCE(v_center ->> 'address', '')
      )
      RETURNING id INTO v_center_id;

      IF NULLIF(v_center ->> 'hours_text', '') IS NOT NULL THEN
        INSERT INTO public.service_center_hours (service_center_id, weekday, hours_text)
        VALUES (v_center_id, 0, v_center ->> 'hours_text');
      END IF;

      INSERT INTO public.service_center_payment_methods (service_center_id, method)
      SELECT v_center_id, value
      FROM jsonb_array_elements_text(COALESCE(v_center -> 'payment_methods', '[]'::jsonb)) AS value
      ON CONFLICT DO NOTHING;

      INSERT INTO public.service_center_social_links (service_center_id, platform, url)
      SELECT v_center_id, key, value
      FROM jsonb_each_text(COALESCE(v_center -> 'social_links', '{}'::jsonb))
      WHERE value <> '' AND key IN ('facebook', 'whatsapp', 'instagram')
      ON CONFLICT DO NOTHING;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4) Schema drift: drop legacy overloads not used by any caller, and the
--    duplicate foreign key (keep service_requests_accepted_offer_fk).
--    Caller check: src/services/request-service.ts passes text for p_currency
--    and p_to_status; no Edge Function calls the legacy variants.
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.submit_request_offer(
  p_request_id uuid,
  p_price numeric,
  p_message text,
  p_estimated_arrival_minutes integer,
  p_currency character
);

DROP FUNCTION IF EXISTS public.transition_service_request(
  p_request_id uuid,
  p_to_status public.request_status_enum
);

ALTER TABLE public.service_requests
  DROP CONSTRAINT IF EXISTS service_requests_accepted_offer_id_fkey;