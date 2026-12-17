/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_PUBLISHABLE_KEY: string;
  readonly VITE_MAP_TILE_URL?: string;
  readonly VITE_MAP_TILE_ATTRIBUTION?: string;
  readonly VITE_MAP_DIRECTIONS_URL?: string;
  readonly VITE_MAP_VIEW_URL?: string;
  readonly VITE_OTP_CAPTCHA_PROVIDER?: "turnstile" | "hcaptcha" | "recaptcha";
  readonly VITE_OTP_CAPTCHA_SITE_KEY?: string;
  /** Optional Sentry DSN. When unset/invalid, Sentry stays disabled. */
  readonly VITE_SENTRY_DSN?: string;
  /** Optional explicit release sent with events. */
  readonly VITE_SENTRY_RELEASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
