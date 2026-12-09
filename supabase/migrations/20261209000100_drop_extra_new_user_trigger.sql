-- Remove the EXTRA signup trigger/function that is not part of the repo migrations.
--
-- Live DB had TWO AFTER-INSERT triggers on auth.users:
--   on_auth_user_created        -> handle_new_user()        (extra/manual; proacl NULL = executable by anon via /rest/v1/rpc/)
--   on_auth_user_created_synly  -> handle_new_synly_user()  (repo, 20261120000000)
--
-- handle_new_user() duplicates handle_new_synly_user()'s work (profile + user_preferences)
-- and is exposed for direct RPC execution by anon. The fixed handle_new_synly_user()
-- (see 20261209000000_fix_handle_new_user_role_enum.sql) now performs the profile creation
-- with the app_role cast, so this duplicate can be dropped safely. This also removes the
-- anon-executable trigger function and restores a single, intended signup path.

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();