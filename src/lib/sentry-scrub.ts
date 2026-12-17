/**
 * Framework-agnostic PII scrubbing helpers for the Sentry integration.
 *
 * Deliberately free of SDK/browser imports so the rules are pure, unit-testable
 * in Node, and shared by every transport (events, breadcrumbs, extras).
 */

const REDACTED = "[redacted]";
const REDACTED_EMAIL = "[redacted-email]";
const REDACTED_PHONE = "[redacted-phone]";
const REDACTED_URL_VALUE = "redacted";

const EMAIL_PATTERN =
  /[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+/g;

// Only explicit phone shapes: international "+", or grouped NANP/regional
// formats. Bare numeric IDs are left alone so stack traces stay useful.
const PHONE_PATTERNS: RegExp[] = [
  /\+\d{1,3}[\s.\-]?(?:\(\d{1,4}\)[\s.\-]?)?\d{3,4}[\s.\-]?\d{3,4}(?:[\s.\-]?\d{1,4})?\b/g,
  /\b\d{3}[.\-\s]\d{3}[.\-\s]\d{4}\b/g,
  /\b\(\d{3}\)[\s.\-]?\d{3}[.\-\s]\d{4}\b/g,
];

const URL_PATTERN = /\bhttps?:\/\/[^\s"'<>]+/gi;

const SENSITIVE_KEY_COMPACT = new Set([
  "authorization",
  "cookie",
  "cookies",
  "password",
  "passwd",
  "pass",
  "pin",
  "token",
  "apikey",
  "servicerole",
  "email",
  "phone",
  "secret",
  "credentials",
  "sessionid",
  "otp",
  "cvv",
  "cardnumber",
  "accountnumber",
  "ip",
  "ipaddress",
  "x-forwarded-for",
  "forwarded",
]);

function keyIsSensitive(key: string): boolean {
  const normalized = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  const compact = normalized.replace(/[^a-z0-9]/g, "");
  if (SENSITIVE_KEY_COMPACT.has(compact)) return true;

  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.some((token) => SENSITIVE_KEY_COMPACT.has(token))) return true;
  // Catch compounds such as "x-api-key", "client_secret", "service_role".
  if (tokens.includes("api") && tokens.includes("key")) return true;
  if (tokens.includes("service") && tokens.includes("role")) return true;
  if (tokens.includes("auth") && tokens.includes("key")) return true;
  return false;
}

function scrubUrlMatch(match: string): string {
  const candidate = match.replace(/[),.;:!?]+$/, "");
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return match;
  }

  let changed = false;

  if (parsed.search) {
    const search = parsed.searchParams;
    for (const key of [...search.keys()]) {
      if (keyIsSensitive(key)) {
        search.set(key, REDACTED_URL_VALUE);
        changed = true;
      }
    }
    if (changed) parsed.search = search.toString();
  }

  if (parsed.hash) {
    const hash = parsed.hash.slice(1);
    const equals = hash.indexOf("=");
    const rawKey = equals === -1 ? hash : hash.slice(0, equals);
    if (keyIsSensitive(decodeURIComponent(rawKey))) {
      parsed.hash = `#${equals === -1 ? encodeURIComponent(rawKey) : rawKey}=${REDACTED_URL_VALUE}`;
      changed = true;
    }
  }

  return changed ? parsed.toString() : match;
}

export function scrubText(input: string): string {
  let output = input.replace(URL_PATTERN, (match) => scrubUrlMatch(match));
  for (const pattern of PHONE_PATTERNS) output = output.replace(pattern, REDACTED_PHONE);
  return output.replace(EMAIL_PATTERN, REDACTED_EMAIL);
}

/**
 * Recursively redacts sensitive keys and PII-looking text.
 *
 * - Keys matching authorization/cookie/password/pin/token/apikey/service_role/
 *   email/phone (and credential-like variants such as client_secret or
 *   x-api-key) become "[redacted]".
 * - Email addresses and phone-like strings anywhere else are replaced.
 * - Cycles are handled via a WeakSet so a malformed event cannot hang the SDK.
 */
export function scrubSensitive(value: unknown, key?: string, seen: WeakSet<object> = new WeakSet()): unknown {
  // Redact the whole value for sensitive keys, including objects/arrays
  // (e.g. a "cookies" object or a "headers" map) rather than leaking children.
  if (key !== undefined && keyIsSensitive(key)) {
    return value === null || value === undefined ? value : REDACTED;
  }
  if (typeof value === "string") return scrubText(value);
  if (value === null || value === undefined) return value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "function") return undefined;

  const object = value as object;
  if (seen.has(object)) return REDACTED;
  seen.add(object);

  if (Array.isArray(value)) return value.map((item) => scrubSensitive(item, undefined, seen));

  if (value instanceof Map) {
    return Object.fromEntries(
      [...value.entries()].map(([mapKey, mapValue]) => [String(mapKey), scrubSensitive(mapValue, String(mapKey), seen)]),
    );
  }
  if (value instanceof Set) return [...value].map((item) => scrubSensitive(item, undefined, seen));

  const record = value as Record<string, unknown>;
  const output: Record<string, unknown> = {};
  for (const [childKey, childValue] of Object.entries(record)) {
    output[childKey] = scrubSensitive(childValue, childKey, seen);
  }
  return output;
}