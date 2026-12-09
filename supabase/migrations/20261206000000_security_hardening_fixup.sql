-- Completion for 20261205000000_security_hardening_and_trigger_fix.sql.
--
-- 20261205000000 revoked excessive privileges from anon on
-- verification_documents but did not revoke the leftover
-- TRUNCATE/REFERENCES/TRIGGER/MAINTAIN letters from authenticated, and the
-- public default ACL retained MAINTAIN for anon/authenticated. This migration
-- closes both gaps without editing the applied migration.

REVOKE ALL ON TABLE public.verification_documents FROM authenticated;
GRANT SELECT, INSERT ON public.verification_documents TO authenticated;

-- Remove the remaining MAINTAIN default-privilege letter for anon/authenticated.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE MAINTAIN ON TABLES FROM anon, authenticated;