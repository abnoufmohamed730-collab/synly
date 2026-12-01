CREATE OR REPLACE FUNCTION public.get_service_center_dashboard_stats(p_service_center_id uuid)
RETURNS TABLE(active_requests bigint, completed_jobs bigint, total_earnings numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user_id uuid := auth.uid(); v_center public.service_centers%ROWTYPE; v_radius numeric;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_center FROM public.service_centers c WHERE c.id=p_service_center_id AND c.owner_id=v_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service center ownership required' USING ERRCODE='42501'; END IF;
  SELECT coalesce(p.alert_radius_km,25) INTO v_radius FROM public.user_preferences p WHERE p.user_id=v_user_id;
  v_radius := coalesce(v_radius,25);
  RETURN QUERY
    SELECT
      (SELECT count(*) FROM public.service_requests r WHERE
        (r.assigned_center_id=v_center.id AND r.status IN ('accepted','in_progress')) OR
        (r.status IN ('pending','offered') AND v_center.is_online AND v_center.verification_status='approved' AND
          extensions.ST_DWithin(
            extensions.ST_SetSRID(extensions.ST_MakePoint(v_center.longitude,v_center.latitude),4326)::extensions.geography,
            extensions.ST_SetSRID(extensions.ST_MakePoint(r.longitude,r.latitude),4326)::extensions.geography,
            v_radius::double precision*1000
          )
        )
      ),
      (SELECT count(*) FROM public.service_requests r WHERE r.assigned_center_id=v_center.id AND r.status='completed'),
      coalesce((SELECT sum(o.price) FROM public.request_offers o JOIN public.service_requests r ON r.id=o.request_id
        WHERE o.service_center_id=v_center.id AND o.status='accepted' AND r.status='completed' AND r.accepted_offer_id=o.id),0);
END;
$$;
REVOKE ALL ON FUNCTION public.get_service_center_dashboard_stats(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_service_center_dashboard_stats(uuid) TO authenticated;
