-- Restore the intended DEFAULT on public.vehicles.model (drift fix).
--
-- 20261120000000_core_schema.sql defined vehicles.model as `text NOT NULL DEFAULT ''`.
-- In the live DB the column is NOT NULL but has NO default (column_default = NULL), so
-- inserts that omit `model` (e.g. the rls-idor e2e fixture: { owner_id, plate_number })
-- write NULL and violate the not-null constraint. Restoring the '' default matches the
-- original schema and lets such inserts succeed.

ALTER TABLE public.vehicles ALTER COLUMN model SET DEFAULT '';