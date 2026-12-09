-- Revoke default PUBLIC/anon execute on set_catalog_order_status (#4b).
--
-- It is SECURITY DEFINER and had default EXECUTE to PUBLIC (proacl NULL), which the
-- advisors flag as anon-executable. The function itself requires auth.uid() and does
-- ownership/transition checks, but defense-in-depth says only authenticated (and
-- service_role) should call it. The app invokes it with the user's session, so
-- granting to authenticated/service_role keeps it working while removing the anon
-- default-execute surface.

REVOKE EXECUTE ON FUNCTION public.set_catalog_order_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_catalog_order_status(uuid, text) TO authenticated, service_role;