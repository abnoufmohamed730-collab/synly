-- Support requests (public /support form) and account deletion requests.
-- Both tables are referenced by src/services/account-data-service.ts and
-- src/pages/support.tsx but were missing from the baseline, which made data
-- export and the support form fail at runtime. Add them with owner-only RLS.

-- Support tickets submitted from the /support page (authenticated users).
CREATE TABLE IF NOT EXISTS public.support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('account', 'safety', 'service', 'technical', 'other')),
  subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 3 AND 120),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 10 AND 3000),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS support_requests_user_created_idx
  ON public.support_requests (user_id, created_at DESC);

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'support_requests' AND policyname = 'Users create own support requests') THEN
    CREATE POLICY "Users create own support requests"
      ON public.support_requests FOR INSERT TO authenticated
      WITH CHECK (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'support_requests' AND policyname = 'Users read own support requests') THEN
    CREATE POLICY "Users read own support requests"
      ON public.support_requests FOR SELECT TO authenticated
      USING (auth.uid() = user_id);
  END IF;
END $$;

GRANT SELECT, INSERT ON public.support_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.support_requests TO service_role;

-- Account deletion requests (audit/status trail for the profile "Delete account" flow).
CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'completed', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS account_deletion_requests_user_created_idx
  ON public.account_deletion_requests (user_id, created_at DESC);

-- At most one pending request per user (matches the client's 23505 fallback handling).
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_requests_pending_user_idx
  ON public.account_deletion_requests (user_id) WHERE status = 'pending';

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'account_deletion_requests' AND policyname = 'Users read own deletion requests') THEN
    CREATE POLICY "Users read own deletion requests"
      ON public.account_deletion_requests FOR SELECT TO authenticated
      USING (auth.uid() = user_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'account_deletion_requests' AND policyname = 'Users create own deletion request') THEN
    CREATE POLICY "Users create own deletion request"
      ON public.account_deletion_requests FOR INSERT TO authenticated
      WITH CHECK (auth.uid() = user_id AND status = 'pending');
  END IF;
END $$;

GRANT SELECT, INSERT ON public.account_deletion_requests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_deletion_requests TO service_role;
