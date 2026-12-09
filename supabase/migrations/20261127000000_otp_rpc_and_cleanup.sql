-- Normalize OTP tables and persist atomic rate-limit reservations even for unknown numbers.
ALTER TABLE public.password_reset_otps ADD COLUMN IF NOT EXISTS phone_e164 text;
ALTER TABLE public.password_reset_tokens ADD COLUMN IF NOT EXISTS phone_e164 text;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'password_reset_otps' AND column_name = 'phone'
  ) THEN
    ALTER TABLE public.password_reset_otps ALTER COLUMN phone DROP NOT NULL;
    UPDATE public.password_reset_otps
      SET phone_e164 = COALESCE(phone_e164, phone)
      WHERE phone_e164 IS NULL AND phone IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'password_reset_tokens' AND column_name = 'phone'
  ) THEN
    ALTER TABLE public.password_reset_tokens ALTER COLUMN phone DROP NOT NULL;
    UPDATE public.password_reset_tokens
      SET phone_e164 = COALESCE(phone_e164, phone)
      WHERE phone_e164 IS NULL AND phone IS NOT NULL;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='password_reset_otps_phone_e164_check' AND conrelid='public.password_reset_otps'::regclass) THEN
    ALTER TABLE public.password_reset_otps ADD CONSTRAINT password_reset_otps_phone_e164_check CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='password_reset_tokens_phone_e164_check' AND conrelid='public.password_reset_tokens'::regclass) THEN
    ALTER TABLE public.password_reset_tokens ADD CONSTRAINT password_reset_tokens_phone_e164_check CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{7,14}$');
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS password_reset_otps_phone_e164_latest_idx ON public.password_reset_otps (phone_e164, created_at DESC) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS password_reset_tokens_phone_e164_latest_idx ON public.password_reset_tokens (phone_e164, created_at DESC) WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS public.password_reset_otp_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone_e164 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_otp_requests_phone_check CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);
CREATE INDEX IF NOT EXISTS password_reset_otp_requests_phone_created_idx ON public.password_reset_otp_requests(phone_e164, created_at DESC);
ALTER TABLE public.password_reset_otp_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_otp_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.password_reset_otp_requests TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_password_reset_otp(p_phone_e164 text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer; v_latest timestamptz;
BEGIN
  IF p_phone_e164 !~ '^\+[1-9][0-9]{7,14}$' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_phone_e164, 0));
  SELECT count(*), max(created_at) INTO v_count, v_latest FROM public.password_reset_otp_requests
    WHERE phone_e164 = p_phone_e164 AND created_at > now() - interval '1 hour';
  IF coalesce(v_latest, '-infinity'::timestamptz) > now() - interval '60 seconds' OR v_count >= 5 THEN RETURN false; END IF;
  INSERT INTO public.password_reset_otp_requests(phone_e164) VALUES (p_phone_e164);
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.consume_password_reset_otp(p_phone_e164 text, p_candidate_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid;
BEGIN
  SELECT id INTO v_id FROM public.password_reset_otps
   WHERE phone_e164 = p_phone_e164 AND otp_hash = p_candidate_hash AND used_at IS NULL
     AND expires_at > now() AND attempts < 5 ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF v_id IS NULL THEN
    UPDATE public.password_reset_otps SET attempts = attempts + 1
      WHERE phone_e164 = p_phone_e164 AND used_at IS NULL AND expires_at > now() AND attempts < 5;
    RETURN false;
  END IF;
  UPDATE public.password_reset_otps SET used_at = now() WHERE id = v_id;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_password_recovery_records()
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_deleted bigint := 0; v_rows bigint;
BEGIN
  DELETE FROM public.password_reset_otps WHERE expires_at < now() OR used_at < now() - interval '1 day';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_deleted := v_deleted + v_rows;
  DELETE FROM public.password_reset_tokens WHERE expires_at < now() OR used_at < now() - interval '1 day';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  v_deleted := v_deleted + v_rows;
  DELETE FROM public.password_reset_otp_requests WHERE created_at < now() - interval '1 day';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_deleted + v_rows;
END;
$$;
REVOKE ALL ON FUNCTION public.reserve_password_reset_otp(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_password_reset_otp(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_password_recovery_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_password_reset_otp(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_password_reset_otp(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_password_recovery_records() TO service_role;
COMMENT ON FUNCTION public.cleanup_password_recovery_records() IS 'Deletes expired or consumed recovery rows and old OTP rate-limit reservations. Invoke periodically from a trusted scheduler/service-role task.';
