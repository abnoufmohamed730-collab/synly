// scripts/seed-e2e-users.mjs
// Creates (or updates) the E2E test users in the Supabase project and ensures
// each has a profiles row with the correct role. Idempotent — safe to re-run.
//
// SAFETY: refuses to run unless ALLOW_E2E_SEED=true AND the target is a
// local/allowlisted test project (or explicitly overridden via
// E2E_ALLOW_NON_LOCAL_SEED=true / E2E_ALLOWED_PROJECT_REF). Known production
// targets in E2E_PRODUCTION_BLOCKLIST are always rejected. Fails closed with a
// non-zero exit code otherwise; never logs secrets.
//
// Required env:
//   SUPABASE_URL                (or E2E_SUPABASE_URL)
//   SUPABASE_SERVICE_ROLE_KEY   (or SUPABASE_SERVICE_KEY)  -- server-only secret
//   ALLOW_E2E_SEED=true         explicit opt-in (required)
//   E2E_TEST_USER_EMAIL / _PASSWORD          -> customer (role=user)
//   E2E_TEST_VENDOR_EMAIL / _PASSWORD        -> vendor   (role=vendor) [optional]
//   E2E_TEST_ADMIN_EMAIL / _PASSWORD         -> admin    (role=admin)  [optional]
//
// Optional guard controls:
//   E2E_ALLOWED_PROJECT_REF    comma-separated project refs allowed for non-local targets
//   E2E_ALLOW_NON_LOCAL_SEED=true   explicit override to allow any non-local (non-blocked) target
//   E2E_PRODUCTION_BLOCKLIST  comma-separated project refs/hosts always treated as production
//
// Usage (local, from the repo root):
//   export SUPABASE_URL="https://<ref>.supabase.co"
//   export SUPABASE_SERVICE_ROLE_KEY="<service_role key>"
//   export ALLOW_E2E_SEED=true
//   export E2E_TEST_USER_EMAIL="..." E2E_TEST_USER_PASSWORD="..."
//   node scripts/seed-e2e-users.mjs
import { createClient } from "@supabase/supabase-js";
import { evaluateSeedGuard } from "./seed-guard.mjs";

const url = process.env.SUPABASE_URL ?? process.env.E2E_SUPABASE_URL;
const serviceRoleKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_KEY;

const guard = evaluateSeedGuard({
  url,
  allowOptIn: process.env.ALLOW_E2E_SEED,
  allowNonLocal: process.env.E2E_ALLOW_NON_LOCAL_SEED,
  allowedProjectRefs: (process.env.E2E_ALLOWED_PROJECT_REF ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean),
  productionBlocklist: (process.env.E2E_PRODUCTION_BLOCKLIST ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean),
});

if (!guard.ok) {
  console.error(`Refusing to seed E2E users: ${guard.reason}`);
  process.exit(1);
}

if (!serviceRoleKey) {
  console.error("Missing SUPABASE_SERVICE_ROLE_KEY. Set it in your environment first (never commit it).");
  process.exit(1);
}

const admin = createClient(url, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const accounts = [
  { email: process.env.E2E_TEST_USER_EMAIL, password: process.env.E2E_TEST_USER_PASSWORD, role: "user" },
  { email: process.env.E2E_TEST_VENDOR_EMAIL, password: process.env.E2E_TEST_VENDOR_PASSWORD, role: "vendor" },
  { email: process.env.E2E_TEST_ADMIN_EMAIL, password: process.env.E2E_TEST_ADMIN_PASSWORD, role: "admin" },
].filter((a) => a.email && a.password);

if (accounts.length === 0) {
  console.error("No E2E_TEST_*_EMAIL/PASSWORD set. Nothing to seed.");
  process.exit(1);
}

async function findIdByEmail(email) {
  let page = 0;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    const found = data.users.find((u) => u.email === email);
    if (found) return found.id;
    if (data.users.length < 200) return null;
    page += 1;
  }
}

let ok = 0;
for (const a of accounts) {
  try {
    let id = await findIdByEmail(a.email);
    let created = false;
    if (!id) {
      const { data, error } = await admin.auth.admin.createUser({
        email: a.email,
        password: a.password,
        email_confirm: true,
        user_metadata: { role: a.role },
      });
      if (error) throw new Error(`createUser: ${error.message}`);
      id = data.user.id;
      created = true;
    } else {
      await admin.auth.admin.updateUserById(id, {
        password: a.password,
        email_confirm: true,
        data: { role: a.role },
      });
    }
    // Trigger normally creates the profile with the role; upsert makes it idempotent.
    const { error: profErr } = await admin.from("profiles").upsert(
      { user_id: id, role: a.role, display_name: a.email.split("@")[0] },
      { onConflict: "user_id" }
    );
    if (profErr) console.warn(`  warn profile upsert ${a.email}: ${profErr.message}`);
    console.log(`${created ? "created" : "updated"} ${a.role.padEnd(6)} ${a.email} (id ${id})`);
    ok += 1;
  } catch (e) {
    console.error(`FAILED ${a.email}: ${e.message}`);
  }
}

console.log(`\n${ok}/${accounts.length} ready.`);
if (ok === 0) process.exit(1);
