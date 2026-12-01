CREATE OR REPLACE FUNCTION public.list_orphan_verification_document_paths()
RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT o.name
  FROM storage.objects o
  WHERE o.bucket_id='verification-docs'
    AND o.created_at < now() - interval '24 hours'
    AND NOT EXISTS (
      SELECT 1 FROM public.verification_documents d WHERE d.storage_path=o.name
    );
$$;
REVOKE ALL ON FUNCTION public.list_orphan_verification_document_paths() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_orphan_verification_document_paths() TO service_role;
COMMENT ON FUNCTION public.list_orphan_verification_document_paths() IS 'Returns verification-docs object paths older than 24 hours without a metadata row. A trusted server task must delete the objects through the Supabase Storage API; never delete storage.objects rows directly.';
