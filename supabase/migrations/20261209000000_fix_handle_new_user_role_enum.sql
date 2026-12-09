-- Fix: "Database error creating new user" (rls-idor.spec.ts:71).
--
-- Root cause: public.profiles.role is an ENUM (app_role: user/vendor/admin) in the
-- live schema, but public.handle_new_synly_user() declared `v_role text` and inserted
-- it into the enum column without a cast. PostgreSQL has no text -> app_role
-- assignment cast, so the trigger raised a type mismatch and the auth.users INSERT
-- aborted. The repo's 20261120000000_core_schema.sql declared profiles.role as text,
-- which is why the bug only appeared after the live column became the enum.
--
-- Fix: cast v_role to public.app_role in the profile INSERT (full body preserved,
-- including the vehicle/emergency/service_center expansion), and revoke direct EXECUTE
-- (this is a trigger, not an RPC — the trigger fires regardless of EXECUTE grants).

CREATE OR REPLACE FUNCTION public.handle_new_synly_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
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
    v_role::public.app_role,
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
$function$;

-- This is a trigger, not an RPC: block direct EXECUTE (matches the intent of
-- 20261120000000_core_schema.sql) and removes it from the /rest/v1/rpc surface.
REVOKE ALL ON FUNCTION public.handle_new_synly_user() FROM PUBLIC, anon, authenticated;