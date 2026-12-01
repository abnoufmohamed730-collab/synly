-- Sensitive columns are writable only through privileged admin/service-role paths.
CREATE OR REPLACE FUNCTION public.profiles_role_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role
    AND coalesce(auth.role(), '') <> 'service_role'
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may change account roles' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS profiles_role_guard_trigger ON public.profiles;
CREATE TRIGGER profiles_role_guard_trigger BEFORE UPDATE OF role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.profiles_role_guard();

CREATE OR REPLACE FUNCTION public.service_centers_verification_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
    AND coalesce(auth.role(), '') <> 'service_role'
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin') THEN
    RAISE EXCEPTION 'Only an administrator may change verification status' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS service_centers_verification_guard_trigger ON public.service_centers;
CREATE TRIGGER service_centers_verification_guard_trigger BEFORE UPDATE OF verification_status ON public.service_centers
FOR EACH ROW EXECUTE FUNCTION public.service_centers_verification_guard();
REVOKE ALL ON FUNCTION public.profiles_role_guard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_centers_verification_guard() FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.profiles_role_guard() IS 'Blocks role changes by non-admin authenticated users.';
COMMENT ON FUNCTION public.service_centers_verification_guard() IS 'Blocks verification changes except authenticated admin RPCs and service-role operations.';
