/**
 * Pure, framework-free helpers for live order tracking.
 *
 * Kept free of React/Supabase so the decision logic (PIN generation, reason
 * labels, distance/ETA/freshness formatting, and stage-transition guards) is
 * directly unit-testable and reusable by both the customer tracking panel and
 * the provider stage controls.
 */

import { formatRouteDistance, formatRouteEta, type RouteLocale } from "./route-format";

export type Lang = "en" | "ar";

export type ReasonCode =
  | "traffic_delay"
  | "waiting_part"
  | "inspection_appointment"
  | "cancellation";

export interface ReasonPreset {
  code: ReasonCode;
  en: string;
  ar: string;
}

/**
 * Quick-select preset reasons (bilingual AR/EN). Persisted as `reason_code`
 * alongside the stage transition; the free-text `note` is stored separately.
 */
export const REASONS: readonly ReasonPreset[] = [
  {
    code: "traffic_delay",
    en: "Traffic / courier delay",
    ar: "زحمة مرور أو تأخير المندوب",
  },
  {
    code: "waiting_part",
    en: "Waiting for spare part",
    ar: "في انتظار توفر قطعة الغيار",
  },
  {
    code: "inspection_appointment",
    en: "Inspection / appointment confirmation",
    ar: "تأكيد موعد الفحص أو الاستلام",
  },
  {
    code: "cancellation",
    en: "Order/request cancellation reason",
    ar: "سبب إلغاء الطلب",
  },
];

const REASON_BY_CODE: Record<ReasonCode, ReasonPreset> = REASONS.reduce(
  (acc, reason) => {
    acc[reason.code] = reason;
    return acc;
  },
  {} as Record<ReasonCode, ReasonPreset>,
);

export function getReasonLabel(code: string | null | undefined, lang: Lang): string {
  if (!code) return "";
  const preset = REASON_BY_CODE[code as ReasonCode];
  if (preset) return lang === "ar" ? preset.ar : preset.en;
  return code;
}

/** Generates a uniform 4-digit PIN (0000–9999) using the CSPRNG when available. */
export function generatePin(): string {
  const randomDigit = (): number => {
    const bytes = new Uint8Array(1);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
      return bytes[0] % 10;
    }
    return Math.floor(Math.random() * 10);
  };
  let pin = "";
  for (let index = 0; index < 4; index += 1) pin += randomDigit();
  return pin;
}

export function isValidPin(pin: string | null | undefined): boolean {
  return typeof pin === "string" && /^[0-9]{4}$/.test(pin);
}

export interface FormattedDistance {
  value: string;
  unit: string;
}

export interface FormattedEta {
  value: string;
  unit: string;
}

export function formatDistance(meters: number, lang: Lang): FormattedDistance {
  return formatRouteDistance(Number.isFinite(meters) ? meters : 0, lang);
}

/** Formats an ETA given in minutes (the shape the server tracks). */
export function formatEtaMinutes(minutes: number, lang: Lang): FormattedEta {
  const safe = Number.isFinite(minutes) && minutes > 0 ? Math.ceil(minutes) : 0;
  if (safe === 0) return { value: "0", unit: lang === "ar" ? "دقيقة" : "min" };
  return {
    value: String(safe),
    unit: lang === "ar" ? (safe === 1 ? "دقيقة" : "دقائق") : "min",
  };
}

/** Formats an ETA given a duration in seconds (route-based). */
export function formatEtaSeconds(seconds: number, lang: Lang): FormattedEta {
  return formatRouteEta(Number.isFinite(seconds) ? seconds : 0, lang);
}

/**
 * Relative freshness label ("Updated just now" / "Updated 5m ago" / ...).
 * Pure and clock-injectable so it is deterministic in tests.
 */
export function formatFreshness(
  iso: string | null | undefined,
  now: number = Date.now(),
  lang: Lang = "en",
): string {
  if (!iso) return lang === "ar" ? "لا توجد تحديثات" : "No updates yet";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return lang === "ar" ? "تحديث غير معروف" : "Unknown update time";
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 30) return lang === "ar" ? "محدّث الآن" : "Updated just now";
  if (seconds < 60) return lang === "ar" ? "محدّث الآن" : "Updated just now";

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return lang === "ar"
      ? `منذ ${minutes} ${minutes === 1 ? "دقيقة" : "دقائق"}`
      : `Updated ${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return lang === "ar"
      ? `منذ ${hours} ${hours === 1 ? "ساعة" : "ساعات"}`
      : `Updated ${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  return lang === "ar"
    ? `منذ ${days} ${days === 1 ? "يوم" : "أيام"}`
    : `Updated ${days}d ago`;
}

export type RequestStatus =
  | "pending"
  | "offered"
  | "accepted"
  | "in_progress"
  | "completed"
  | "cancelled";

/** Statuses in which live tracking/chat/map is active for the customer. */
export const ACTIVE_TRACKING_STATUSES: readonly RequestStatus[] = ["accepted", "in_progress"];

/** Terminal statuses: stop streaming, go read-only, show the summary. */
export const TERMINAL_STATUSES: readonly RequestStatus[] = ["completed", "cancelled"];

export function isActiveTracking(status: string): boolean {
  return (ACTIVE_TRACKING_STATUSES as readonly string[]).includes(status);
}

export function isTerminal(status: string): boolean {
  return (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export interface StageTransition {
  from: RequestStatus;
  to: RequestStatus;
}

/**
 * The allowed provider-side stage transitions, mirroring the RPC guards so the
 * UI can disable invalid actions and tests can pin the rules. Completion is
 * separate (requires the PIN) and cancellation is separate (destructive).
 */
export const ALLOWED_STAGE_TRANSITIONS: readonly StageTransition[] = [
  { from: "accepted", to: "in_progress" },
];

export function canAdvanceTo(status: string, to: string): boolean {
  return ALLOWED_STAGE_TRANSITIONS.some((t) => t.from === status && t.to === to);
}

/** Next forward stage for a given status, or null when none (terminal/invalid). */
export function nextStage(status: string): RequestStatus | null {
  if (status === "accepted") return "in_progress";
  if (status === "in_progress") return null; // completion requires the PIN
  return null;
}

export function formatEtaForTracking(
  etaMinutes: number | null | undefined,
  lang: Lang,
): FormattedEta | null {
  if (etaMinutes === null || etaMinutes === undefined || !Number.isFinite(etaMinutes)) return null;
  return formatEtaMinutes(etaMinutes, lang);
}
