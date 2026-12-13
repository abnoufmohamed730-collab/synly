export type LiveEntityType = "service_request" | "order";

export type LiveReasonCode =
  | "traffic_delay"
  | "waiting_part"
  | "inspection_appointment"
  | "cancellation";

export interface LiveReason {
  code: LiveReasonCode;
  en: string;
  ar: string;
}

export const LIVE_REASONS: readonly LiveReason[] = [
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

export const LIVE_REASON_BY_CODE: Record<LiveReasonCode, LiveReason> =
  LIVE_REASONS.reduce((accumulator, reason) => {
    accumulator[reason.code] = reason;
    return accumulator;
  }, {} as Record<LiveReasonCode, LiveReason>);

export interface LiveStatusEvent {
  id: string;
  entity_type: LiveEntityType;
  entity_id: string;
  actor_id: string | null;
  from_status: string | null;
  to_status: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface LiveTrackingUpdate {
  id: string;
  entity_type: LiveEntityType;
  entity_id: string;
  provider_id: string | null;
  latitude: number | null;
  longitude: number | null;
  heading: number | null;
  speed: number | null;
  eta_minutes: number | null;
  distance_km: number | null;
  status: string | null;
  reason_code: string | null;
  note: string | null;
  created_at: string;
}

export interface LiveMessage {
  id: string;
  entity_type: LiveEntityType;
  entity_id: string;
  sender_id: string;
  sender_role: "customer" | "provider" | "system";
  body: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
  read_at: string | null;
}

export interface LiveRating {
  id: string;
  entity_type: LiveEntityType;
  entity_id: string;
  customer_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface VerificationCode {
  id: string;
  entity_type: LiveEntityType;
  entity_id: string;
  pin: string;
  created_at: string;
  consumed_at: string | null;
}

export interface ActivityItem {
  id: string;
  at: string;
  kind: "status" | "update";
  from_status: string | null;
  to_status: string;
  reason_code: string | null;
  note: string | null;
}

export const ACTIVE_STATUSES = ["accepted", "in_progress"] as const;
export const OPEN_STATUSES = ["pending", "offered", "accepted", "in_progress"] as const;
export const TERMINAL_STATUSES = ["completed", "cancelled", "fulfilled"] as const;

export function isActiveStatus(status: string | null | undefined): boolean {
  return status !== null && status !== undefined && (ACTIVE_STATUSES as readonly string[]).includes(status);
}

export function isOpenStatus(status: string | null | undefined): boolean {
  return status !== null && status !== undefined && (OPEN_STATUSES as readonly string[]).includes(status);
}

export function isTerminalStatus(status: string | null | undefined): boolean {
  return status !== null && status !== undefined && (TERMINAL_STATUSES as readonly string[]).includes(status);
}

export function generatePin(): string {
  let pin = "";
  do {
    pin = Math.floor(1000 + Math.random() * 9000).toString();
  } while (pin === "0000");
  return pin;
}

export function isValidPin(value: string | null | undefined): value is string {
  return typeof value === "string" && /^[0-9]{4}$/.test(value);
}

export function normalizeReasonCode(code: string | null | undefined): LiveReasonCode | null {
  if (code && LIVE_REASONS.some((reason) => reason.code === code)) {
    return code as LiveReasonCode;
  }
  return null;
}

export function reasonLabel(code: string | null | undefined, locale: "en" | "ar"): string {
  const normalized = normalizeReasonCode(code);
  if (!normalized) return "";
  const reason = LIVE_REASON_BY_CODE[normalized];
  return locale === "ar" ? reason.ar : reason.en;
}

export function formatDistance(km: number | null | undefined, locale: "en" | "ar"): string {
  if (km === null || km === undefined || !Number.isFinite(km)) return "—";
  if (km < 1) return `${Math.round(km * 1000)} ${locale === "ar" ? "م" : "m"}`;
  return `${km.toFixed(1)} ${locale === "ar" ? "كم" : "km"}`;
}

export function formatEtaMinutes(minutes: number | null | undefined, locale: "en" | "ar"): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return "";
  const safe = Math.max(0, Math.round(minutes));
  if (safe === 0) return locale === "ar" ? "فوراً" : "now";
  if (safe === 1) return locale === "ar" ? "دقيقة واحدة" : "1 min";
  return `${safe} ${locale === "ar" ? "دقائق" : "min"}`;
}

export function formatEtaTime(iso: string | null | undefined, locale: "en" | "ar", now = Date.now()): string {
  if (!iso) return "";
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return "";
  const diff = time - now;
  if (diff <= 0) {
    return locale === "ar" ? "الآن" : "now";
  }
  try {
    return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(time));
  } catch {
    return new Date(time).toLocaleTimeString(locale === "ar" ? "ar-EG" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  }
}

export function formatUpdateAge(iso: string | null | undefined, locale: "en" | "ar", now = Date.now()): string {
  if (!iso) return "";
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return "";
  const minutes = Math.floor(Math.max(0, now - time) / 60_000);
  if (minutes < 1) return locale === "ar" ? "الآن" : "just now";
  if (minutes < 60) return locale === "ar" ? `منذ ${minutes} دقيقة` : `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return locale === "ar" ? `منذ ${hours} ساعة` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return locale === "ar" ? `منذ ${days} يوم` : `${days}d ago`;
}

export type Freshness = "fresh" | "stale" | "delayed";

export function freshness(iso: string | null | undefined, now = Date.now()): Freshness {
  if (!iso) return "delayed";
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return "delayed";
  const ageMs = now - time;
  if (ageMs < 60_000) return "fresh";
  if (ageMs < 300_000) return "stale";
  return "delayed";
}

export function buildActivity(
  events: LiveStatusEvent[],
  updates: LiveTrackingUpdate[],
): ActivityItem[] {
  const items: ActivityItem[] = [
    ...events.map((event) => ({
      id: `event-${event.id}`,
      at: event.created_at,
      kind: "status" as const,
      from_status: event.from_status,
      to_status: event.to_status,
      reason_code:
        typeof event.metadata?.reason_code === "string" ? event.metadata.reason_code : null,
      note: typeof event.metadata?.note === "string" ? event.metadata.note : null,
    })),
    ...updates.map((update) => ({
      id: `update-${update.id}`,
      at: update.created_at,
      kind: "update" as const,
      from_status: null,
      to_status: update.status ?? "update",
      reason_code: update.reason_code,
      note: update.note,
    })),
  ];

  return items.sort((a, b) => b.at.localeCompare(a.at));
}

export function latestUpdate(updates: LiveTrackingUpdate[]): LiveTrackingUpdate | null {
  return updates.length > 0 ? updates[0] : null;
}

export function canProviderStart(status: string | null | undefined): boolean {
  return status === "accepted";
}

export function canProviderComplete(status: string | null | undefined): boolean {
  return status === "in_progress";
}

export function canProviderCancel(status: string | null | undefined): boolean {
  return isActiveStatus(status);
}

export function canCustomerCancel(status: string | null | undefined): boolean {
  return status === "pending" || status === "offered" || status === "accepted";
}

export function canRate(status: string | null | undefined): boolean {
  return isTerminalStatus(status);
}