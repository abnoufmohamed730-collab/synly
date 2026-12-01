-- E.164 constraints for profile, service-center, contact, and recovery numbers.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='profiles_phone_e164_e164_check' AND conrelid='public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_phone_e164_e164_check
      CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='service_centers_phone_e164_e164_check' AND conrelid='public.service_centers'::regclass) THEN
    ALTER TABLE public.service_centers ADD CONSTRAINT service_centers_phone_e164_e164_check
      CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='emergency_contacts_phone_e164_e164_check' AND conrelid='public.emergency_contacts'::regclass) THEN
    ALTER TABLE public.emergency_contacts ADD CONSTRAINT emergency_contacts_phone_e164_e164_check
      CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_e164_key ON public.profiles(phone_e164) WHERE phone_e164 IS NOT NULL;
COMMENT ON COLUMN public.profiles.phone_e164 IS 'Unique user phone number in E.164 format; NULL is allowed until supplied.';
COMMENT ON COLUMN public.service_centers.phone_e164 IS 'Service center phone number in E.164 format.';
COMMENT ON COLUMN public.emergency_contacts.phone_e164 IS 'Emergency contact phone number in E.164 format.';
