-- RLS policy duplicate cleanup (#3).
--
-- public.profiles had BOTH the admin-inclusive pair from the repo migration
-- ("Profile owner read"/"Profile owner update", using is_synly_admin()) AND
-- owner-only duplicates ("profiles_owner_select"/"profiles_owner_update"). Postgres
-- ORs permissive policies, so the owner-only ones were fully subsumed by the
-- admin-inclusive ones (which also allow admins). Dropping them removes the
-- redundancy without changing effective access. Other tables still carry similar
-- overlaps; this migration targets the unambiguous profiles duplicates only.

DROP POLICY IF EXISTS "profiles_owner_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_owner_update" ON public.profiles;