-- Authenticated RPC contracts used by the current client.

CREATE OR REPLACE FUNCTION public.create_catalog_order(p_service_center_id uuid, p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_order_id uuid; v_line record; v_item public.catalog_items%ROWTYPE; v_total numeric(12,2) := 0; v_line_total numeric(12,2);
BEGIN
  IF v_user IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'Sign in and select at least one catalog item'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=v_user AND p.role='user') THEN RAISE EXCEPTION 'Customer account required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=p_service_center_id AND c.verification_status='approved') THEN RAISE EXCEPTION 'Approved service center not found'; END IF;
  INSERT INTO public.orders(customer_id,service_center_id,status,total) VALUES(v_user,p_service_center_id,'pending',0) RETURNING id INTO v_order_id;
  FOR v_line IN
    SELECT x.item_id, sum(x.quantity)::integer AS quantity
    FROM jsonb_to_recordset(p_items) AS x(item_id uuid, quantity integer)
    GROUP BY x.item_id ORDER BY x.item_id
  LOOP
    IF v_line.item_id IS NULL OR v_line.quantity IS NULL OR v_line.quantity < 1 OR v_line.quantity > 99 THEN RAISE EXCEPTION 'Invalid catalog order quantity'; END IF;
    SELECT * INTO v_item FROM public.catalog_items i WHERE i.id=v_line.item_id AND i.service_center_id=p_service_center_id AND i.is_active FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Catalog item is unavailable'; END IF;
    IF v_item.item_type='part' AND (v_item.stock IS NULL OR v_item.stock < v_line.quantity) THEN RAISE EXCEPTION 'Insufficient stock for %',v_item.name; END IF;
    v_line_total := v_item.price * v_line.quantity;
    v_total := v_total + v_line_total;
    INSERT INTO public.order_items(order_id,catalog_item_id,name_snapshot,quantity,unit_price,line_total)
      VALUES(v_order_id,v_item.id,v_item.name,v_line.quantity,v_item.price,v_line_total);
    IF v_item.item_type='part' THEN UPDATE public.catalog_items SET stock=stock-v_line.quantity, updated_at=now() WHERE id=v_item.id; END IF;
  END LOOP;
  UPDATE public.orders SET total=v_total,updated_at=now() WHERE id=v_order_id;
  RETURN v_order_id;
END;
$$;

DROP FUNCTION IF EXISTS public.transition_catalog_order(uuid, text);

CREATE OR REPLACE FUNCTION public.transition_catalog_order(p_order_id uuid, p_to_status text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_order public.orders%ROWTYPE; v_user uuid := auth.uid(); v_vendor boolean;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id=p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  SELECT EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=v_order.service_center_id AND c.owner_id=v_user) INTO v_vendor;
  IF v_vendor AND v_order.status='pending' AND p_to_status IN ('accepted','rejected') THEN
    UPDATE public.orders SET status=p_to_status,updated_at=now() WHERE id=p_order_id;
  ELSIF v_vendor AND v_order.status='accepted' AND p_to_status='fulfilled' THEN
    UPDATE public.orders SET status='fulfilled',updated_at=now() WHERE id=p_order_id;
  ELSIF v_order.customer_id=v_user AND v_order.status='pending' AND p_to_status='cancelled' THEN
    UPDATE public.orders SET status='cancelled',updated_at=now() WHERE id=p_order_id;
  ELSE
    RAISE EXCEPTION 'Order transition is not permitted' USING ERRCODE='42501';
  END IF;
  IF v_order.status='pending' AND p_to_status IN ('rejected','cancelled') THEN
    UPDATE public.catalog_items ci SET stock=ci.stock+reserved.quantity,updated_at=now()
    FROM (SELECT oi.catalog_item_id,sum(oi.quantity)::integer AS quantity
      FROM public.order_items oi JOIN public.catalog_items item ON item.id=oi.catalog_item_id
      WHERE oi.order_id=p_order_id AND item.item_type='part' GROUP BY oi.catalog_item_id) reserved
    WHERE ci.id=reserved.catalog_item_id;
  END IF;
  RETURN p_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.search_nearby_centers(
  p_latitude double precision, p_longitude double precision, p_radius_km double precision DEFAULT 20,
  p_service_type text DEFAULT NULL, p_open_now boolean DEFAULT NULL, p_query text DEFAULT NULL
)
RETURNS TABLE(id uuid,name text,service_type text,phone_e164 text,latitude double precision,longitude double precision,address text,distance_km double precision,is_online boolean,open_now boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id,c.name,c.service_type,c.phone_e164,c.latitude,c.longitude,c.address,
    extensions.ST_Distance(extensions.ST_SetSRID(extensions.ST_MakePoint(c.longitude,c.latitude),4326)::extensions.geography,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude,p_latitude),4326)::extensions.geography)/1000.0,
    c.is_online,c.is_online
  FROM public.service_centers c
  WHERE auth.uid() IS NOT NULL AND c.verification_status='approved'
    AND p_latitude BETWEEN -90 AND 90 AND p_longitude BETWEEN -180 AND 180
    AND p_radius_km > 0 AND p_radius_km <= 200
    AND extensions.ST_DWithin(extensions.ST_SetSRID(extensions.ST_MakePoint(c.longitude,c.latitude),4326)::extensions.geography,
      extensions.ST_SetSRID(extensions.ST_MakePoint(p_longitude,p_latitude),4326)::extensions.geography,p_radius_km*1000)
    AND (p_service_type IS NULL OR c.service_type=p_service_type)
    AND (p_open_now IS NULL OR c.is_online=p_open_now)
    AND (p_query IS NULL OR c.name ILIKE '%'||p_query||'%' OR c.service_type ILIKE '%'||p_query||'%')
  ORDER BY 8,c.name;
$$;

CREATE OR REPLACE FUNCTION public.create_service_request(
  p_request_type text,p_urgency text,p_description text,p_latitude double precision,p_longitude double precision,
  p_address text DEFAULT NULL,p_vehicle_id uuid DEFAULT NULL,p_scheduled_at timestamptz DEFAULT NULL,p_assigned_center_id uuid DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_request_id uuid;
BEGIN
  IF v_user IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.user_id=v_user AND p.role='user') THEN RAISE EXCEPTION 'Customer account required' USING ERRCODE='42501'; END IF;
  IF p_request_type NOT IN ('towing','battery','tire','fuel','lockout','mechanical','maintenance','spare_parts','other') OR p_urgency NOT IN ('normal','urgent','emergency','scheduled') THEN RAISE EXCEPTION 'Invalid request category or urgency'; END IF;
  IF length(btrim(p_description)) NOT BETWEEN 5 AND 2000 OR p_latitude NOT BETWEEN -90 AND 90 OR p_longitude NOT BETWEEN -180 AND 180 OR (p_address IS NOT NULL AND length(p_address)>300) THEN RAISE EXCEPTION 'Invalid request details or location'; END IF;
  IF p_scheduled_at IS NOT NULL AND p_scheduled_at<=now() THEN RAISE EXCEPTION 'Scheduled time must be in the future'; END IF;
  IF p_vehicle_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.vehicles v WHERE v.id=p_vehicle_id AND v.owner_id=v_user) THEN RAISE EXCEPTION 'Vehicle does not belong to this customer' USING ERRCODE='42501'; END IF;
  IF p_assigned_center_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.service_centers c WHERE c.id=p_assigned_center_id AND c.verification_status='approved') THEN RAISE EXCEPTION 'Selected service center is unavailable'; END IF;
  INSERT INTO public.service_requests(customer_id,vehicle_id,request_type,urgency,description,latitude,longitude,address,scheduled_at,assigned_center_id)
    VALUES(v_user,p_vehicle_id,p_request_type,p_urgency,btrim(p_description),p_latitude,p_longitude,nullif(btrim(p_address),''),p_scheduled_at,p_assigned_center_id)
    RETURNING id INTO v_request_id;
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_request_offer(p_request_id uuid,p_price numeric,p_message text DEFAULT NULL,p_estimated_arrival_minutes integer DEFAULT NULL,p_currency text DEFAULT 'EGP')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_center public.service_centers%ROWTYPE; v_request public.service_requests%ROWTYPE; v_offer uuid;
BEGIN
  SELECT * INTO v_center FROM public.service_centers WHERE owner_id=v_user FOR UPDATE;
  IF NOT FOUND OR v_center.verification_status<>'approved' OR NOT v_center.is_online THEN RAISE EXCEPTION 'An approved online service center is required' USING ERRCODE='42501'; END IF;
  IF p_price IS NULL OR p_price<=0 OR p_currency IS NULL OR p_currency NOT IN ('EGP') OR (p_message IS NOT NULL AND length(p_message)>2000) OR (p_estimated_arrival_minutes IS NOT NULL AND p_estimated_arrival_minutes NOT BETWEEN 0 AND 1440) THEN RAISE EXCEPTION 'Invalid offer details'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status NOT IN ('pending','offered') OR (v_request.assigned_center_id IS NOT NULL AND v_request.assigned_center_id<>v_center.id) THEN RAISE EXCEPTION 'Request is no longer available'; END IF;
  IF NOT extensions.ST_DWithin(extensions.ST_SetSRID(extensions.ST_MakePoint(v_center.longitude,v_center.latitude),4326)::extensions.geography,extensions.ST_SetSRID(extensions.ST_MakePoint(v_request.longitude,v_request.latitude),4326)::extensions.geography,coalesce((SELECT p.alert_radius_km FROM public.user_preferences p WHERE p.user_id=v_center.owner_id),25)*1000) THEN RAISE EXCEPTION 'Request is outside this center alert radius'; END IF;
  INSERT INTO public.request_offers(request_id,service_center_id,price,currency,message,estimated_arrival_minutes)
    VALUES(p_request_id,v_center.id,p_price,p_currency,nullif(btrim(p_message),''),p_estimated_arrival_minutes) RETURNING id INTO v_offer;
  UPDATE public.service_requests SET status='offered',updated_at=now() WHERE id=p_request_id AND status='pending';
  RETURN v_offer;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_request_offer(p_offer_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid:=auth.uid(); v_offer public.request_offers%ROWTYPE; v_request public.service_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_offer FROM public.request_offers WHERE id=p_offer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=v_offer.request_id FOR UPDATE;
  IF v_request.customer_id<>v_user OR v_request.status NOT IN ('pending','offered') OR v_offer.status<>'pending' THEN RAISE EXCEPTION 'Offer cannot be accepted' USING ERRCODE='42501'; END IF;
  UPDATE public.request_offers SET status=CASE WHEN id=p_offer_id THEN 'accepted' ELSE 'declined' END WHERE request_id=v_request.id AND status='pending';
  UPDATE public.service_requests SET status='accepted',assigned_center_id=v_offer.service_center_id,accepted_offer_id=p_offer_id,updated_at=now() WHERE id=v_request.id;
  RETURN v_request.id;
END;
$$;

DROP FUNCTION IF EXISTS public.decline_service_request(uuid);

CREATE OR REPLACE FUNCTION public.decline_service_request(p_request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_center public.service_centers%ROWTYPE; v_request public.service_requests%ROWTYPE; v_offer uuid;
BEGIN
  SELECT * INTO v_center FROM public.service_centers WHERE owner_id=auth.uid() AND verification_status='approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved service center required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status NOT IN ('pending','offered') OR (v_request.assigned_center_id IS NOT NULL AND v_request.assigned_center_id<>v_center.id) THEN RAISE EXCEPTION 'Request is no longer available'; END IF;
  INSERT INTO public.request_offers(request_id,service_center_id,price,currency,status) VALUES(p_request_id,v_center.id,0,'EGP','declined') RETURNING id INTO v_offer;
  RETURN v_offer;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_service_request(p_request_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.service_requests SET status='cancelled',cancelled_at=now(),updated_at=now()
   WHERE id=p_request_id AND customer_id=auth.uid() AND status IN ('pending','offered');
  IF NOT FOUND THEN RAISE EXCEPTION 'Request cannot be cancelled' USING ERRCODE='42501'; END IF;
  RETURN p_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_service_request(p_request_id uuid,p_to_status text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_center_id uuid;
BEGIN
  SELECT id INTO v_center_id FROM public.service_centers WHERE owner_id=auth.uid() AND verification_status='approved';
  IF v_center_id IS NULL THEN RAISE EXCEPTION 'Approved service center required' USING ERRCODE='42501'; END IF;
  IF p_to_status NOT IN ('in_progress','completed') THEN RAISE EXCEPTION 'Invalid request transition'; END IF;
  IF p_to_status='in_progress' THEN
    UPDATE public.service_requests SET status='in_progress',updated_at=now() WHERE id=p_request_id AND assigned_center_id=v_center_id AND status='accepted';
  ELSE
    UPDATE public.service_requests SET status='completed',updated_at=now() WHERE id=p_request_id AND assigned_center_id=v_center_id AND status='in_progress';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Request transition is not permitted' USING ERRCODE='42501'; END IF;
  RETURN p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_catalog_order(uuid,jsonb) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.transition_catalog_order(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.search_nearby_centers(double precision,double precision,double precision,text,boolean,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.create_service_request(text,text,text,double precision,double precision,text,uuid,timestamptz,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.submit_request_offer(uuid,numeric,text,integer,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.accept_request_offer(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.decline_service_request(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.cancel_service_request(uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.transition_service_request(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_catalog_order(uuid,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_catalog_order(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.search_nearby_centers(double precision,double precision,double precision,text,boolean,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_service_request(text,text,text,double precision,double precision,text,uuid,timestamptz,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_request_offer(uuid,numeric,text,integer,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_request_offer(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_service_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_service_request(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_service_request(uuid,text) TO authenticated;
