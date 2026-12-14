// scripts/seed-guard.mjs
// Pure target-safety guard for the E2E seed script. Shared by
// scripts/seed-e2e-users.mjs (at runtime) and unit tests
// (src/lib/tests/seed-guard.test.ts). No side effects; never logs secrets.
//
// Fails closed: missing opt-in, a blocked/production target, or a non-local
// target that is neither allowlisted nor explicitly overridden all return
// ok:false so the caller exits non-zero before mutating anything.

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"]);

/** Extracts the Supabase project ref (first label) or the hostname. */
export function parseProjectRef(url) {
  try {
    const { hostname } = new URL(url);
    // Supabase project ref = first label of <ref>[.pooler].supabase.co[.pooler]
    const match = hostname.match(/^(?:[a-z0-9-]+\.)?(?:pooler\.)?([a-z0-9-]+)\.(?:supabase\.(?:co|in|com))$/i);
    return match ? match[1] : hostname;
  } catch {
    return null;
  }
}

export function isLocalUrl(url) {
  try {
    const { hostname } = new URL(url);
    if (LOCAL_HOSTS.has(hostname)) return true;
    return hostname.endsWith(".localhost");
  } catch {
    return false;
  }
}

/**
 * @param {object} input
 * @param {string} [input.url] target Supabase URL
 * @param {string} [input.allowOptIn] ALLOW_E2E_SEED value
 * @param {string} [input.allowNonLocal] E2E_ALLOW_NON_LOCAL_SEED value
 * @param {string[]} [input.allowedProjectRefs] allowlisted project refs/hosts
 * @param {string[]} [input.productionBlocklist] refs/hosts always treated as production
 * @returns {{ ok: boolean, reason?: string, projectRef?: string | null }}
 */
export function evaluateSeedGuard(input) {
  const {
    url,
    allowOptIn,
    allowNonLocal,
    allowedProjectRefs = [],
    productionBlocklist = [],
  } = input ?? {};

  if (!url) return { ok: false, reason: "missing SUPABASE_URL / E2E_SUPABASE_URL" };
  if (allowOptIn !== "true") {
    return { ok: false, reason: "missing opt-in: set ALLOW_E2E_SEED=true before seeding E2E users" };
  }

  const projectRef = parseProjectRef(url);
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return { ok: false, reason: "unparseable SUPABASE_URL" };
  }

  const blocklist = productionBlocklist.filter(Boolean);
  if (blocklist.some((entry) => entry === projectRef || entry === host)) {
    return { ok: false, reason: `target looks like production/blocked (${host || projectRef})` };
  }

  if (isLocalUrl(url)) return { ok: true, projectRef };
  if (allowNonLocal === "true") return { ok: true, projectRef };

  const allowlisted = (allowedProjectRefs ?? []).some((entry) => entry && entry === projectRef);
  if (allowlisted) return { ok: true, projectRef };

  return {
    ok: false,
    reason: `non-local target ${host || projectRef} is not allowlisted; set E2E_ALLOWED_PROJECT_REF (or E2E_ALLOW_NON_LOCAL_SEED=true) to confirm it is a test/staging project`,
  };
}