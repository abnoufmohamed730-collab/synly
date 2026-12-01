CREATE OR REPLACE FUNCTION public.get_catalog_order_customer_details(p_order_ids uuid[])
RETURNS TABLE(order_id uuid, display_name text, phone_e164 text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  RETURN QUERY
    SELECT o.id, p.display_name, p.phone_e164
    FROM public.orders o
    JOIN public.service_centers c ON c.id=o.service_center_id AND c.owner_id=v_user_id
    JOIN public.profiles p ON p.user_id=o.customer_id
    WHERE o.id=ANY(p_order_ids);
END;
$$;
REVOKE ALL ON FUNCTION public.get_catalog_order_customer_details(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_catalog_order_customer_details(uuid[]) TO authenticated;
