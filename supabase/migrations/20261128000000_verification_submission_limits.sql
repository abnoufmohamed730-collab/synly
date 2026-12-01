-- Serialize per-owner/document-type submissions to enforce the three-attempt limit under concurrency.
CREATE OR REPLACE FUNCTION public.enforce_verification_submission_limit()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS DISTINCT FROM NEW.user_id OR NOT EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.user_id = NEW.user_id AND p.role = 'vendor'
  ) THEN
    RAISE EXCEPTION 'Vendor account required to submit verification documents' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text || ':' || NEW.doc_type, 0));
  SELECT count(*) INTO v_count FROM public.verification_documents
    WHERE user_id = NEW.user_id AND doc_type = NEW.doc_type;
  IF v_count >= 3 THEN RAISE EXCEPTION 'Maximum verification submissions reached'; END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS verification_submission_limit ON public.verification_documents;
CREATE TRIGGER verification_submission_limit BEFORE INSERT ON public.verification_documents
FOR EACH ROW EXECUTE FUNCTION public.enforce_verification_submission_limit();
REVOKE ALL ON FUNCTION public.enforce_verification_submission_limit() FROM PUBLIC, anon, authenticated;
