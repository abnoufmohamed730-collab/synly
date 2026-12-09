-- Fix accept_request_offer type error (surfaced by `supabase db lint`).
--
-- In the live schema, request_offers.status is the enum request_offer_status_enum and
-- service_requests.status is the enum request_status_enum (the repo's core_schema.sql
-- declared both as text). The original function assigned plain text literals
-- ('accepted'/'declined') to those enum columns, which raises
-- "column status is of type ... enum but expression is of type text" and fails at
-- runtime. Cast both assignments to their enum types; the rest of the logic is unchanged.

CREATE OR REPLACE FUNCTION public.accept_request_offer(p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path = ''
AS $function$
DECLARE v_user uuid:=auth.uid(); v_offer public.request_offers%ROWTYPE; v_request public.service_requests%ROWTYPE;
BEGIN
  SELECT * INTO v_offer FROM public.request_offers WHERE id=p_offer_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found'; END IF;
  SELECT * INTO v_request FROM public.service_requests WHERE id=v_offer.request_id FOR UPDATE;
  IF v_request.customer_id<>v_user OR v_request.status NOT IN ('pending','offered') OR v_offer.status<>'pending' THEN RAISE EXCEPTION 'Offer cannot be accepted' USING ERRCODE='42501'; END IF;
  UPDATE public.request_offers SET status=CASE WHEN id=p_offer_id THEN 'accepted'::public.request_offer_status_enum ELSE 'declined'::public.request_offer_status_enum END WHERE request_id=v_request.id AND status='pending';
  UPDATE public.service_requests SET status='accepted'::public.request_status_enum,assigned_center_id=v_offer.service_center_id,accepted_offer_id=p_offer_id,updated_at=now() WHERE id=v_request.id;
  RETURN v_request.id;
END;
$function$;