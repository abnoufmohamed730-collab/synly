-- Vendor verification documents: private metadata, bounded retries, owner/admin access.
CREATE TABLE IF NOT EXISTS public.verification_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  doc_type text NOT NULL CHECK (doc_type IN ('commercial_register', 'tax_id')),
  storage_path text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS verification_documents_owner_created_idx ON public.verification_documents (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS verification_documents_pending_idx ON public.verification_documents (created_at DESC) WHERE status = 'pending';
GRANT SELECT, INSERT ON public.verification_documents TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.verification_documents TO service_role;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='verification_documents' AND policyname='Owners read verification documents') THEN
    CREATE POLICY "Owners read verification documents" ON public.verification_documents FOR SELECT TO authenticated USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='verification_documents' AND policyname='Owners submit verification documents') THEN
    CREATE POLICY "Owners submit verification documents" ON public.verification_documents FOR INSERT TO authenticated WITH CHECK (
      auth.uid() = user_id AND status = 'pending' AND notes IS NULL AND reviewed_at IS NULL AND reviewed_by IS NULL
      AND (SELECT count(*) FROM public.verification_documents d WHERE d.user_id = auth.uid() AND d.doc_type = verification_documents.doc_type) < 3
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'vendor')
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='verification_documents' AND policyname='Admins read verification documents') THEN
    CREATE POLICY "Admins read verification documents" ON public.verification_documents FOR SELECT TO authenticated USING (
      EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
    );
  END IF;
END $$;
COMMENT ON TABLE public.verification_documents IS 'Private vendor business verification documents; owners may submit up to three attempts per document type.';

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('verification-docs', 'verification-docs', false, 5242880, ARRAY['image/jpeg','image/png','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 5242880, allowed_mime_types = ARRAY['image/jpeg','image/png','application/pdf'];

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='Verification owners read own documents') THEN
    CREATE POLICY "Verification owners read own documents" ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'verification-docs' AND (storage.foldername(name))[1] = auth.uid()::text
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='Verification owners upload own documents') THEN
    CREATE POLICY "Verification owners upload own documents" ON storage.objects FOR INSERT TO authenticated WITH CHECK (
      bucket_id = 'verification-docs' AND (storage.foldername(name))[1] = auth.uid()::text
      AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'vendor')
      AND lower(storage.extension(name)) IN ('jpg','jpeg','png','pdf')
    );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='Verification admins read documents') THEN
    CREATE POLICY "Verification admins read documents" ON storage.objects FOR SELECT TO authenticated USING (
      bucket_id = 'verification-docs' AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = auth.uid() AND p.role = 'admin')
    );
  END IF;
END $$;
