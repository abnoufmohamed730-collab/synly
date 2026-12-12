-- Phase 1: bound the OTP/recovery cleanup to batches of 500 so large cleanups
-- never hold long table locks. Recreates cleanup_password_recovery_records with the
-- SAME signature (idempotent CREATE OR REPLACE). This is a NEW migration — the
-- original 20261127000000_otp_rpc_and_cleanup.sql is not edited (applied migrations
-- are immutable; a new migration is the safe path).

CREATE OR REPLACE FUNCTION public.cleanup_password_recovery_records()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted bigint := 0;
  v_rows bigint;
BEGIN
  LOOP
    DELETE FROM public.password_reset_otps
    WHERE id IN (
      SELECT id FROM public.password_reset_otps
      WHERE expires_at < now() OR used_at < now() - interval '1 day'
      LIMIT 500
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted := v_deleted + v_rows;
    EXIT WHEN v_rows = 0;
  END LOOP;

  LOOP
    DELETE FROM public.password_reset_tokens
    WHERE ctid IN (
      SELECT ctid FROM public.password_reset_tokens
      WHERE expires_at < now() OR used_at < now() - interval '1 day'
      LIMIT 500
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted := v_deleted + v_rows;
    EXIT WHEN v_rows = 0;
  END LOOP;

  LOOP
    DELETE FROM public.password_reset_otp_requests
    WHERE id IN (
      SELECT id FROM public.password_reset_otp_requests
      WHERE created_at < now() - interval '1 day'
      LIMIT 500
    );
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted := v_deleted + v_rows;
    EXIT WHEN v_rows = 0;
  END LOOP;

  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_password_recovery_records() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_password_recovery_records() TO service_role;
COMMENT ON FUNCTION public.cleanup_password_recovery_records()
  IS 'Deletes expired or consumed recovery rows and old OTP rate-limit reservations in batches of 500 (bounded, avoids long table locks). Invoke periodically from a trusted scheduler/service-role task.';
