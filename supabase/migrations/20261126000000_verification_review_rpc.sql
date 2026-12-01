-- Administrative review is the only client-facing path that changes verification state.
CREATE OR REPLACE FUNCTION public.review_vendor_verification(
  p_document_id uuid,
  p_status text,
  p_notes text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc public.verification_documents%ROWTYPE;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin') THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Review status must be approved or rejected';
  END IF;
  IF p_status = 'rejected' AND length(btrim(coalesce(p_notes, ''))) = 0 THEN
    RAISE EXCEPTION 'Review notes are required when rejecting a document';
  END IF;
  SELECT * INTO v_doc FROM public.verification_documents WHERE id = p_document_id FOR UPDATE;
  IF NOT FOUND OR v_doc.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending verification document not found';
  END IF;
  UPDATE public.verification_documents
    SET status = p_status, notes = nullif(btrim(p_notes), ''), reviewed_at = now(), reviewed_by = auth.uid()
    WHERE id = v_doc.id;

  IF p_status = 'approved' THEN
    UPDATE public.service_centers SET verification_status = 'approved', is_online = false
      WHERE owner_id = v_doc.user_id;
  ELSE
    UPDATE public.service_centers SET verification_status = 'rejected', is_online = false
      WHERE owner_id = v_doc.user_id;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.review_vendor_verification(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_vendor_verification(uuid, text, text) TO authenticated, service_role;

-- Session revocation is privileged backend work only. auth.sessions is Supabase-managed.
CREATE OR REPLACE FUNCTION public.revoke_user_sessions(p_user_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM auth.sessions WHERE user_id = p_user_id;
$$;
REVOKE ALL ON FUNCTION public.revoke_user_sessions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_user_sessions(uuid) TO service_role;
