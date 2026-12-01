-- Keep vendor discovery limited to requests that are still actionable.
DROP POLICY IF EXISTS "Request customer vendor and admin read" ON public.service_requests;
CREATE POLICY "Request customer vendor and admin read" ON public.service_requests
FOR SELECT TO authenticated USING(
  customer_id=auth.uid()
  OR (assigned_center_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=assigned_center_id AND c.owner_id=auth.uid()))
  OR (status IN ('pending','offered') AND EXISTS(
    SELECT 1 FROM public.service_centers c WHERE c.owner_id=auth.uid() AND c.verification_status='approved' AND c.is_online
      AND extensions.ST_DWithin(
        extensions.ST_SetSRID(extensions.ST_MakePoint(c.longitude,c.latitude),4326)::extensions.geography,
        extensions.ST_SetSRID(extensions.ST_MakePoint(latitude,longitude),4326)::extensions.geography,
        coalesce((SELECT p.alert_radius_km FROM public.user_preferences p WHERE p.user_id=auth.uid()),25)*1000
      )
  ))
  OR public.is_synly_admin()
);

-- The notification UI only changes read_at; prevent clients from editing event content or ownership.
REVOKE UPDATE ON TABLE public.notifications FROM authenticated;
GRANT UPDATE(read_at) ON TABLE public.notifications TO authenticated;
