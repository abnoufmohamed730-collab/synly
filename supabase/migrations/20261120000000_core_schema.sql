-- Core Synly schema, inferred from the checked-in application data contracts.
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','vendor','admin')),
  display_name text NOT NULL DEFAULT '',
  phone_e164 text,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ar')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS display_name text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone_e164 text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'en';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  alert_radius_km numeric NOT NULL DEFAULT 15 CHECK (alert_radius_km BETWEEN 1 AND 200),
  notifications_enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  make text, model text NOT NULL DEFAULT '', year integer CHECK (year BETWEEN 1886 AND 2200),
  plate_number text NOT NULL DEFAULT '', transmission text, fuel_type text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vehicles_owner_created_idx ON public.vehicles(owner_id, created_at);
CREATE TABLE IF NOT EXISTS public.emergency_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text, phone_e164 text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS emergency_contacts_owner_created_idx ON public.emergency_contacts(owner_id, created_at);

CREATE TABLE IF NOT EXISTS public.service_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL, service_type text NOT NULL, description text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '', latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  phone_e164 text, emergency_phone_e164 text,
  is_online boolean NOT NULL DEFAULT false,
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_centers_status_online_idx ON public.service_centers(verification_status, is_online);
CREATE INDEX IF NOT EXISTS service_centers_location_gix ON public.service_centers USING gist ((extensions.ST_SetSRID(extensions.ST_MakePoint(longitude, latitude),4326)::extensions.geography));
CREATE TABLE IF NOT EXISTS public.service_center_hours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6), hours_text text NOT NULL DEFAULT '', UNIQUE(service_center_id,weekday)
);
CREATE TABLE IF NOT EXISTS public.service_center_payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  method text NOT NULL, UNIQUE(service_center_id,method)
);
CREATE TABLE IF NOT EXISTS public.service_center_social_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('facebook','whatsapp','instagram')), url text NOT NULL,
  UNIQUE(service_center_id,platform)
);

CREATE TABLE IF NOT EXISTS public.catalog_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('service','part')), name text NOT NULL,
  description text NOT NULL DEFAULT '', price numeric(12,2) NOT NULL CHECK (price >= 0),
  stock integer, unit text, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((item_type = 'part' AND stock IS NOT NULL AND stock >= 0) OR (item_type = 'service' AND stock IS NULL))
);
CREATE INDEX IF NOT EXISTS catalog_items_center_active_idx ON public.catalog_items(service_center_id,item_type,name) WHERE is_active;
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES auth.users(id),
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','fulfilled','cancelled')),
  total numeric(12,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_customer_created_idx ON public.orders(customer_id,created_at DESC);
CREATE INDEX IF NOT EXISTS orders_center_created_idx ON public.orders(service_center_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  catalog_item_id uuid REFERENCES public.catalog_items(id) ON DELETE SET NULL,
  name_snapshot text NOT NULL, quantity integer NOT NULL CHECK (quantity > 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0), line_total numeric(12,2) NOT NULL CHECK (line_total >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS order_items_order_idx ON public.order_items(order_id);

CREATE TABLE IF NOT EXISTS public.service_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  vehicle_id uuid REFERENCES public.vehicles(id) ON DELETE SET NULL,
  request_type text NOT NULL CHECK (request_type IN ('towing','battery','tire','fuel','lockout','mechanical','maintenance','spare_parts','other')),
  urgency text NOT NULL CHECK (urgency IN ('normal','urgent','emergency','scheduled')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','offered','accepted','in_progress','completed','cancelled')),
  description text NOT NULL CHECK (length(description) BETWEEN 5 AND 2000),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90), longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  address text CHECK (address IS NULL OR length(address) <= 300), scheduled_at timestamptz,
  assigned_center_id uuid REFERENCES public.service_centers(id) ON DELETE SET NULL,
  accepted_offer_id uuid, cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS service_requests_customer_created_idx ON public.service_requests(customer_id,created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_status_created_idx ON public.service_requests(status,created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_location_gix ON public.service_requests USING gist ((extensions.ST_SetSRID(extensions.ST_MakePoint(longitude,latitude),4326)::extensions.geography));
CREATE TABLE IF NOT EXISTS public.request_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_id uuid NOT NULL REFERENCES public.service_requests(id) ON DELETE CASCADE,
  service_center_id uuid NOT NULL REFERENCES public.service_centers(id) ON DELETE CASCADE,
  price numeric(12,2) NOT NULL CHECK (price >= 0), currency text NOT NULL DEFAULT 'EGP', message text,
  estimated_arrival_minutes integer CHECK (estimated_arrival_minutes BETWEEN 0 AND 1440),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(request_id,service_center_id)
);
CREATE INDEX IF NOT EXISTS request_offers_request_created_idx ON public.request_offers(request_id,created_at);
CREATE INDEX IF NOT EXISTS request_offers_center_created_idx ON public.request_offers(service_center_id,created_at DESC);
ALTER TABLE public.service_requests DROP CONSTRAINT IF EXISTS service_requests_accepted_offer_fk;
ALTER TABLE public.service_requests ADD CONSTRAINT service_requests_accepted_offer_fk FOREIGN KEY (accepted_offer_id) REFERENCES public.request_offers(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL, title text NOT NULL, message text NOT NULL,
  entity_type text, entity_id uuid, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON public.notifications(user_id,created_at DESC);

-- New signups may request only the public user/vendor roles. Admin is never taken from signup metadata.
CREATE OR REPLACE FUNCTION public.handle_new_synly_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_meta jsonb := coalesce(NEW.raw_user_meta_data,'{}'::jsonb); v_role text; v_center jsonb; v_vehicle jsonb; v_contact jsonb; v_center_id uuid;
BEGIN
  v_role := CASE WHEN v_meta->>'role' = 'vendor' THEN 'vendor' ELSE 'user' END;
  INSERT INTO public.profiles(user_id,role,display_name,phone_e164,locale)
    VALUES(NEW.id,v_role,coalesce(v_meta->>'display_name',''),nullif(v_meta->>'phone_e164',''),CASE WHEN v_meta->>'locale'='ar' THEN 'ar' ELSE 'en' END)
    ON CONFLICT(user_id) DO NOTHING;
  INSERT INTO public.user_preferences(user_id) VALUES(NEW.id) ON CONFLICT(user_id) DO NOTHING;
  IF v_role = 'user' THEN
    v_vehicle := v_meta->'vehicle'; v_contact := v_meta->'emergency_contact';
    IF v_vehicle IS NOT NULL THEN
      INSERT INTO public.vehicles(owner_id,model,year,plate_number,transmission,fuel_type)
      VALUES(NEW.id,coalesce(v_vehicle->>'model',''),nullif(v_vehicle->>'year','')::integer,coalesce(v_vehicle->>'plate_number',''),v_vehicle->>'transmission',v_vehicle->>'fuel_type');
    END IF;
    IF v_contact IS NOT NULL THEN
      INSERT INTO public.emergency_contacts(owner_id,name,phone_e164)
      VALUES(NEW.id,v_contact->>'name',v_contact->>'phone_e164');
    END IF;
  ELSE
    v_center := v_meta->'service_center';
    IF v_center IS NOT NULL AND nullif(v_center->>'latitude','') IS NOT NULL AND nullif(v_center->>'longitude','') IS NOT NULL THEN
      INSERT INTO public.service_centers(owner_id,name,service_type,phone_e164,emergency_phone_e164,latitude,longitude,address)
      VALUES(NEW.id,coalesce(v_center->>'name',''),coalesce(v_center->>'service_type',''),v_center->>'phone_e164',v_center->>'emergency_phone_e164',(v_center->>'latitude')::double precision,(v_center->>'longitude')::double precision,coalesce(v_center->>'address',''))
      RETURNING id INTO v_center_id;
      IF nullif(v_center->>'hours_text','') IS NOT NULL THEN
        INSERT INTO public.service_center_hours(service_center_id,weekday,hours_text) VALUES(v_center_id,0,v_center->>'hours_text');
      END IF;
      INSERT INTO public.service_center_payment_methods(service_center_id,method)
        SELECT v_center_id, value FROM jsonb_array_elements_text(coalesce(v_center->'payment_methods','[]'::jsonb)) AS value ON CONFLICT DO NOTHING;
      INSERT INTO public.service_center_social_links(service_center_id,platform,url)
        SELECT v_center_id,key,value FROM jsonb_each_text(coalesce(v_center->'social_links','{}'::jsonb)) WHERE value <> '' AND key IN ('facebook','whatsapp','instagram') ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS on_auth_user_created_synly ON auth.users;
CREATE TRIGGER on_auth_user_created_synly AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_synly_user();
REVOKE ALL ON FUNCTION public.handle_new_synly_user() FROM PUBLIC, anon, authenticated;

-- Explicit API grants; policies below remain the row-level authorization boundary.
GRANT SELECT,UPDATE ON public.profiles TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.user_preferences TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.vehicles,public.emergency_contacts TO authenticated;
GRANT SELECT,UPDATE ON public.service_centers TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.service_center_hours,public.service_center_payment_methods,public.service_center_social_links TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.catalog_items TO authenticated;
GRANT SELECT ON public.orders,public.order_items,public.service_requests,public.request_offers TO authenticated;
GRANT SELECT,UPDATE ON public.notifications TO authenticated;
GRANT ALL ON public.profiles,public.user_preferences,public.vehicles,public.emergency_contacts,public.service_centers,public.service_center_hours,public.service_center_payment_methods,public.service_center_social_links,public.catalog_items,public.orders,public.order_items,public.service_requests,public.request_offers,public.notifications TO service_role;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['profiles','user_preferences','vehicles','emergency_contacts','service_centers','service_center_hours','service_center_payment_methods','service_center_social_links','catalog_items','orders','order_items','service_requests','request_offers','notifications'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.is_synly_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles WHERE user_id=auth.uid() AND role='admin');
$$;
REVOKE ALL ON FUNCTION public.is_synly_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_synly_admin() TO authenticated, service_role;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='profiles' AND policyname='Profile owner read') THEN CREATE POLICY "Profile owner read" ON public.profiles FOR SELECT TO authenticated USING(user_id=auth.uid() OR public.is_synly_admin()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='profiles' AND policyname='Profile owner update') THEN CREATE POLICY "Profile owner update" ON public.profiles FOR UPDATE TO authenticated USING(user_id=auth.uid() OR public.is_synly_admin()) WITH CHECK(user_id=auth.uid() OR public.is_synly_admin()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='user_preferences' AND policyname='Preferences owner access') THEN CREATE POLICY "Preferences owner access" ON public.user_preferences FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='vehicles' AND policyname='Vehicle owner access') THEN CREATE POLICY "Vehicle owner access" ON public.vehicles FOR ALL TO authenticated USING(owner_id=auth.uid()) WITH CHECK(owner_id=auth.uid()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='emergency_contacts' AND policyname='Emergency contact owner access') THEN CREATE POLICY "Emergency contact owner access" ON public.emergency_contacts FOR ALL TO authenticated USING(owner_id=auth.uid()) WITH CHECK(owner_id=auth.uid()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_centers' AND policyname='Approved centers read') THEN CREATE POLICY "Approved centers read" ON public.service_centers FOR SELECT TO authenticated USING(verification_status='approved' OR owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_centers' AND policyname='Center owner update') THEN CREATE POLICY "Center owner update" ON public.service_centers FOR UPDATE TO authenticated USING(owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')) WITH CHECK((owner_id=auth.uid() AND (is_online=false OR verification_status='approved')) OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_center_hours' AND policyname='Center hours read') THEN CREATE POLICY "Center hours read" ON public.service_center_hours FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND (c.verification_status='approved' OR c.owner_id=auth.uid() OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')))); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_center_hours' AND policyname='Center hours owner write') THEN CREATE POLICY "Center hours owner write" ON public.service_center_hours FOR ALL TO authenticated USING(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid())) WITH CHECK(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid())); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_center_payment_methods' AND policyname='Center payment methods access') THEN CREATE POLICY "Center payment methods access" ON public.service_center_payment_methods FOR ALL TO authenticated USING(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND (c.owner_id=auth.uid() OR c.verification_status='approved'))) WITH CHECK(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid())); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_center_social_links' AND policyname='Center social links access') THEN CREATE POLICY "Center social links access" ON public.service_center_social_links FOR ALL TO authenticated USING(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND (c.owner_id=auth.uid() OR c.verification_status='approved'))) WITH CHECK(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid())); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='catalog_items' AND policyname='Catalog visible and owner writable') THEN CREATE POLICY "Catalog visible and owner writable" ON public.catalog_items FOR SELECT TO authenticated USING(is_active AND EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.verification_status='approved') OR EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid())); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='catalog_items' AND policyname='Catalog owner write') THEN CREATE POLICY "Catalog owner write" ON public.catalog_items FOR ALL TO authenticated USING(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid() AND c.verification_status='approved')) WITH CHECK(EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid() AND c.verification_status='approved')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='orders' AND policyname='Order participants read') THEN CREATE POLICY "Order participants read" ON public.orders FOR SELECT TO authenticated USING(customer_id=auth.uid() OR EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='order_items' AND policyname='Order item participants read') THEN CREATE POLICY "Order item participants read" ON public.order_items FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.orders o WHERE o.id=order_id AND (o.customer_id=auth.uid() OR EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=o.service_center_id AND c.owner_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')))); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='service_requests' AND policyname='Request customer vendor and admin read') THEN CREATE POLICY "Request customer vendor and admin read" ON public.service_requests FOR SELECT TO authenticated USING(customer_id=auth.uid() OR (assigned_center_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=assigned_center_id AND c.owner_id=auth.uid())) OR EXISTS(SELECT 1 FROM public.service_centers c WHERE c.owner_id=auth.uid() AND c.verification_status='approved' AND c.is_online AND extensions.ST_DWithin(extensions.ST_SetSRID(extensions.ST_MakePoint(c.longitude,c.latitude),4326)::extensions.geography,extensions.ST_SetSRID(extensions.ST_MakePoint(longitude,latitude),4326)::extensions.geography,coalesce((SELECT p.alert_radius_km FROM public.user_preferences p WHERE p.user_id=auth.uid()),25)*1000)) OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='request_offers' AND policyname='Offer participants read') THEN CREATE POLICY "Offer participants read" ON public.request_offers FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.service_requests r WHERE r.id=request_id AND r.customer_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=service_center_id AND c.owner_id=auth.uid()) OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.user_id=auth.uid() AND a.role='admin')); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='notifications' AND policyname='Notification owner read') THEN CREATE POLICY "Notification owner read" ON public.notifications FOR SELECT TO authenticated USING(user_id=auth.uid()); END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='notifications' AND policyname='Notification owner read receipt') THEN CREATE POLICY "Notification owner read receipt" ON public.notifications FOR UPDATE TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid()); END IF;
END $$;

REVOKE ALL ON public.profiles,public.user_preferences,public.vehicles,public.emergency_contacts,public.service_centers,public.service_center_hours,public.service_center_payment_methods,public.service_center_social_links,public.catalog_items,public.orders,public.order_items,public.service_requests,public.request_offers,public.notifications FROM anon;
