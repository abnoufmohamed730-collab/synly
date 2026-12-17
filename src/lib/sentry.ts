import * as Sentry from "@sentry/react";
import { scrubSensitive } from "./sentry-scrub";

const DSN_KEY = "VITE_SENTRY_DSN" as const;
const RELEASE_KEY = "VITE_SENTRY_RELEASE" as const;

let initialized = false;

export function getSentryDsn(): string {
  const value = import.meta.env[DSN_KEY];
  return typeof value === "string" ? value.trim() : "";
}

function getRelease(): string | undefined {
  const value = import.meta.env[RELEASE_KEY];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Accepts only well-formed Sentry DSNs: HTTPS, an `*.ingest.sentry.io` host,
 * and a numeric project id at the end of the path. Anything else (including a
 * plausible-looking but wrong host) keeps the SDK disabled rather than
 * shipping events to an attacker-controlled endpoint.
 */
export function isValidSentryDsn(dsn: string): boolean {
  const value = dsn.trim();
  if (!value) return false;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (!/(^|\.)ingest(?:\.[a-z0-9-]+)*\.sentry\.io$/i.test(url.hostname)) return false;

  const segments = url.pathname.split("/").filter(Boolean);
  const projectId = segments[segments.length - 1];
  return Boolean(projectId && /^\d+$/.test(projectId));
}

/**
 * Initializes Sentry when a valid DSN is configured. Safe to call once at
 * startup: with no/invalid DSN it is a no-op and returns false.
 */
export function initSentry(): boolean {
  const dsn = getSentryDsn();
  if (!isValidSentryDsn(dsn)) return false;
  if (initialized) return true;

  try {
    Sentry.init({
      dsn,
      environment: import.meta.env.MODE,
      release: getRelease(),
      // v10 baseline: do not attach PII (cookies, auth headers, user data)
      // automatically. The scrubber below is defense-in-depth for everything
      // that does get attached. (v11 removed sendDefaultPii in favor of a
      // more permissive dataCollection default; we pin v10 for this baseline.)
      sendDefaultPii: false,
      beforeSend: (event) => {
        try {
          return scrubSensitive(event) as typeof event;
        } catch {
          // Never let scrubbing failure send unscrubbed data upstream.
          return null;
        }
      },
      beforeBreadcrumb: (breadcrumb) => {
        try {
          return scrubSensitive(breadcrumb) as typeof breadcrumb;
        } catch {
          return breadcrumb;
        }
      },
    });
    initialized = true;
    return true;
  } catch {
    return false;
  }
}

/**
 * Captures a frontend exception for Sentry when initialized; otherwise a
 * silent no-op. Never throws (Sentry must not take the app down).
 *
 * @returns The Sentry event id when captured, otherwise undefined.
 */
export function captureAppException(error: unknown, context?: Record<string, unknown>): string | undefined {
  if (!initialized) return undefined;
  try {
    const eventId = Sentry.captureException(error, context ? { extra: context } : undefined);
    return eventId || undefined;
  } catch {
    return undefined;
  }
}