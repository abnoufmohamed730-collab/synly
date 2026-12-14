import { supabase } from "../integrations/supabase/client";
import { getAuthenticatedUser, getRole, isServiceCenterOwner } from "./auth-guards";
import type { RequestOffer, ServiceRequest } from "./request-service";
import { createLiveTimelineSync, type LiveSyncStatus, type SyncTarget } from "../lib/live-sync";
import type {
  LiveEntityType,
  LiveMessage,
  LiveRating,
  LiveStatusEvent,
  LiveTrackingUpdate,
  VerificationCode,
} from "../lib/live-order";

export interface LiveCenter {
  id: string;
  name: string;
  service_type: string;
  phone_e164: string | null;
  latitude: number;
  longitude: number;
  address: string | null;
}

export interface LiveOrder {
  id: string;
  customer_id: string;
  service_center_id: string;
  status: string;
  total: number;
  created_at: string;
  updated_at: string;
}

export interface LiveTimeline {
  entityType: LiveEntityType;
  request: ServiceRequest | null;
  order: LiveOrder | null;
  offers: RequestOffer[];
  center: LiveCenter | null;
  updates: LiveTrackingUpdate[];
  messages: LiveMessage[];
  events: LiveStatusEvent[];
  code: VerificationCode | null;
  rating: LiveRating | null;
}

type MaybeSingleResult<T> = { data: T | null; error: { message: string } | null };

async function unwrap<T>(result: MaybeSingleResult<T> | PromiseLike<MaybeSingleResult<T>>): Promise<T> {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data as T;
}

async function unwrapRpc<T>(result: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await result;
  if (error) throw new Error(error.message);
  return data as T;
}

/**
 * Maps low-level RPC/PostgreSQL errors to a friendly, localized message so users
 * get clear feedback on locked/invalid PIN attempts and telemetry validation errors.
 * Falls back to the raw message for anything unrecognized.
 */
export function toLiveTrackingErrorMessage(error: unknown, t: (key: string) => string): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/too many incorrect attempts/i.test(raw)) return t("tracking.pinLocked");
  if (/no active verification code|verification code expired/i.test(raw)) return t("tracking.pinExpired");
  if (/invalid verification code/i.test(raw)) return t("tracking.invalidPin");
  if (/invalid telemetry|heading must be between|speed must be non-negative|eta must be non-negative|distance must be non-negative|invalid coordinates/i.test(raw)) {
    return t("tracking.invalidTelemetry");
  }
  return raw;
}

interface CenterRow {
  id: string;
  name: string;
  service_type: string;
  phone_e164: string | null;
  latitude: number;
  longitude: number;
  address: string | null;
}

interface OrderRow {
  id: string;
  customer_id: string;
  service_center_id: string;
  status: string;
  total: number;
  created_at: string;
  updated_at: string;
}

interface RequestEventRow {
  id: string;
  request_id: string;
  actor_id: string | null;
  from_status: string | null;
  to_status: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

interface OrderEventRow {
  id: string;
  order_id: string;
  actor_id: string | null;
  from_status: string | null;
  to_status: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

async function fetchCenter(centerId: string | null): Promise<LiveCenter | null> {
  if (!centerId) return null;
  const { data, error } = await supabase
    .from("service_centers")
    .select("id,name,service_type,phone_e164,latitude,longitude,address")
    .eq("id", centerId)
    .maybeSingle();
  if (error || !data) return null;
  return data as CenterRow;
}

function normalizeRequestEvent(event: RequestEventRow): LiveStatusEvent {
  return {
    id: event.id,
    entity_type: "service_request",
    entity_id: event.request_id,
    actor_id: event.actor_id,
    from_status: event.from_status,
    to_status: event.to_status,
    metadata: event.metadata ?? {},
    created_at: event.created_at,
  };
}

function normalizeOrderEvent(event: OrderEventRow): LiveStatusEvent {
  return {
    id: event.id,
    entity_type: "order",
    entity_id: event.order_id,
    actor_id: event.actor_id,
    from_status: event.from_status,
    to_status: event.to_status,
    metadata: event.metadata ?? {},
    created_at: event.created_at,
  };
}

async function assertParticipant(customerId: string, centerId: string | null, userId: string): Promise<void> {
  if (customerId === userId) return;
  if (await isServiceCenterOwner(centerId, userId)) return;
  if ((await getRole(userId)) === "admin") return;
  throw new Error("Forbidden: you are not authorized to view this live timeline.");
}

export async function fetchLiveTimeline(entityType: LiveEntityType, entityId: string): Promise<LiveTimeline | null> {
  const user = await getAuthenticatedUser();
  if (entityType === "service_request") {
    const { data: request, error: requestError } = await supabase
      .from("service_requests")
      .select("*")
      .eq("id", entityId)
      .maybeSingle();
    if (requestError) throw new Error(requestError.message);
    if (!request) return null;

    const serviceRequest = request as ServiceRequest;
    const centerId = serviceRequest.assigned_center_id;

    // Fail fast before loading offers/updates/messages/PIN/ratings/events.
    await assertParticipant(serviceRequest.customer_id, centerId, user.id);

    const [offers, updates, messages, events, code, rating, center] = await Promise.all([
      supabase
        .from("request_offers")
        .select("*, service_centers(name, service_type, phone_e164)")
        .eq("request_id", entityId)
        .order("created_at", { ascending: true }),
      supabase
        .from("live_order_updates")
        .select("*")
        .eq("entity_type", "service_request")
        .eq("entity_id", entityId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("order_messages")
        .select("*")
        .eq("entity_type", "service_request")
        .eq("entity_id", entityId)
        .order("created_at", { ascending: true })
        .limit(200),
      supabase
        .from("request_status_events")
        .select("*")
        .eq("request_id", entityId)
        .order("created_at", { ascending: true }),
      supabase
        .from("order_verification_codes")
        .select("*")
        .eq("entity_type", "service_request")
        .eq("entity_id", entityId)
        .maybeSingle(),
      supabase
        .from("order_ratings")
        .select("*")
        .eq("entity_type", "service_request")
        .eq("entity_id", entityId)
        .maybeSingle(),
      fetchCenter(centerId),
    ]);

    if (updates.error) throw new Error(updates.error.message);
    if (messages.error) throw new Error(messages.error.message);
    if (events.error) throw new Error(events.error.message);

    return {
      entityType,
      request: serviceRequest,
      order: null,
      offers: (offers.data ?? []) as RequestOffer[],
      center: center as LiveCenter | null,
      updates: (updates.data ?? []) as LiveTrackingUpdate[],
      messages: (messages.data ?? []) as LiveMessage[],
      events: ((events.data ?? []) as RequestEventRow[]).map(normalizeRequestEvent),
      code: (code.data ?? null) as VerificationCode | null,
      rating: (rating.data ?? null) as LiveRating | null,
    };
  }

  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select("*")
    .eq("id", entityId)
    .maybeSingle();
  if (orderError) throw new Error(orderError.message);
  if (!order) return null;

  const liveOrder = order as LiveOrder;

  // Fail fast before loading the order timeline data.
  await assertParticipant(liveOrder.customer_id, liveOrder.service_center_id, user.id);
  const [updates, messages, events, code, rating, center] = await Promise.all([
    supabase
      .from("live_order_updates")
      .select("*")
      .eq("entity_type", "order")
      .eq("entity_id", entityId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("order_messages")
      .select("*")
      .eq("entity_type", "order")
      .eq("entity_id", entityId)
      .order("created_at", { ascending: true })
      .limit(200),
    supabase
      .from("order_status_events")
      .select("*")
      .eq("order_id", entityId)
      .order("created_at", { ascending: true }),
    supabase
      .from("order_verification_codes")
      .select("*")
      .eq("entity_type", "order")
      .eq("entity_id", entityId)
      .maybeSingle(),
    supabase
      .from("order_ratings")
      .select("*")
      .eq("entity_type", "order")
      .eq("entity_id", entityId)
      .maybeSingle(),
    fetchCenter(liveOrder.service_center_id),
  ]);

  if (updates.error) throw new Error(updates.error.message);
  if (messages.error) throw new Error(messages.error.message);
  if (events.error) throw new Error(events.error.message);

  return {
    entityType,
    request: null,
    order: liveOrder,
    offers: [],
    center: center as LiveCenter | null,
    updates: (updates.data ?? []) as LiveTrackingUpdate[],
    messages: (messages.data ?? []) as LiveMessage[],
    events: ((events.data ?? []) as OrderEventRow[]).map(normalizeOrderEvent),
    code: (code.data ?? null) as VerificationCode | null,
    rating: (rating.data ?? null) as LiveRating | null,
  };
}

export interface SubscribeToLiveTimelineOptions {
  /** Optional connection-state sink for UI indicators. */
  onStatusChange?: (status: LiveSyncStatus) => void;
  /** Fallback poll interval while Realtime is not live (default 20s). */
  pollIntervalMs?: number;
  /** First resubscribe backoff delay (default 2s). */
  retryBaseMs?: number;
  /** Backoff ceiling (default 30s). */
  retryMaxMs?: number;
  /** Debounce for resyncs triggered by row events (default 300ms). */
  resyncDebounceMs?: number;
  /** Event target for lifecycle events; defaults to `window`. */
  target?: SyncTarget | null;
  /** Connectivity probe; defaults to `navigator.onLine`. */
  isOnline?: () => boolean;
  /** Visibility probe; defaults to `document.visibilityState === "visible"`. */
  isVisible?: () => boolean;
}

export function subscribeToLiveTimeline(
  entityType: LiveEntityType,
  entityId: string,
  onChange: () => void,
  options: SubscribeToLiveTimelineOptions = {},
): () => void {
  const channel = supabase.channel(`live-${entityType}-${entityId}-${crypto.randomUUID()}`);

  const controller = createLiveTimelineSync(
    {
      onResync: onChange,
      onRetry: () => {
        // Supabase re-uses the channel; re-subscribing resumes the stream and
        // emits SUBSCRIBED (or another failure, which backs off and retries).
        void channel.subscribe();
      },
      onStatusChange: options.onStatusChange,
    },
    {
      pollIntervalMs: options.pollIntervalMs,
      retryBaseMs: options.retryBaseMs,
      retryMaxMs: options.retryMaxMs,
      resyncDebounceMs: options.resyncDebounceMs,
      target: options.target ?? (typeof window === "undefined" ? null : window),
      isOnline: options.isOnline,
      isVisible: options.isVisible,
    },
  );

  channel
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "live_order_updates", filter: `entity_id=eq.${entityId}` },
      () => controller.scheduleResync(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "order_messages", filter: `entity_id=eq.${entityId}` },
      () => controller.scheduleResync(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "order_verification_codes", filter: `entity_id=eq.${entityId}` },
      () => controller.scheduleResync(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "order_ratings", filter: `entity_id=eq.${entityId}` },
      () => controller.scheduleResync(),
    );

  if (entityType === "service_request") {
    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "request_status_events", filter: `request_id=eq.${entityId}` },
        () => controller.scheduleResync(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "service_requests", filter: `id=eq.${entityId}` },
        () => controller.scheduleResync(),
      );
  } else {
    channel
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "order_status_events", filter: `order_id=eq.${entityId}` },
        () => controller.scheduleResync(),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders", filter: `id=eq.${entityId}` },
        () => controller.scheduleResync(),
      );
  }

  void Promise.resolve(channel.subscribe((status) => controller.handleChannelStatus(status))).catch(() =>
    controller.handleChannelStatus("CHANNEL_ERROR"),
  );

  return () => {
    // Stop timers/listeners first so a late CLOSED status cannot reschedule
    // work, then detach the Supabase channel.
    controller.stop();
    void supabase.removeChannel(channel);
  };
}

export async function sendLiveMessage(
  entityType: LiveEntityType,
  entityId: string,
  body: string,
  latitude?: number | null,
  longitude?: number | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("send_order_message", {
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_body: body,
      p_latitude: latitude ?? null,
      p_longitude: longitude ?? null,
    }),
  );
}

export async function markLiveMessagesRead(entityType: LiveEntityType, entityId: string): Promise<number> {
  return unwrapRpc(
    supabase.rpc("mark_order_messages_read", {
      p_entity_type: entityType,
      p_entity_id: entityId,
    }),
  );
}

export async function submitLiveRating(
  entityType: LiveEntityType,
  entityId: string,
  rating: number,
  comment?: string | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("submit_order_rating", {
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_rating: rating,
      p_comment: comment ?? null,
    }),
  );
}

export async function reorderServiceRequest(requestId: string): Promise<string> {
  return unwrapRpc(supabase.rpc("reorder_service_request", { p_request_id: requestId }));
}

export async function transitionLiveRequest(
  requestId: string,
  toStatus: "in_progress" | "completed",
  reasonCode?: string | null,
  note?: string | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("transition_service_request", {
      p_request_id: requestId,
      p_to_status: toStatus,
      p_reason_code: reasonCode ?? null,
      p_note: note ?? null,
    }),
  );
}

export async function completeLiveRequestWithPin(
  requestId: string,
  pin: string,
  reasonCode?: string | null,
  note?: string | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("complete_service_request_with_pin", {
      p_request_id: requestId,
      p_pin: pin,
      p_reason_code: reasonCode ?? null,
      p_note: note ?? null,
    }),
  );
}

export async function cancelLiveRequest(
  requestId: string,
  reasonCode?: string | null,
  note?: string | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("cancel_service_request", {
      p_request_id: requestId,
      p_reason_code: reasonCode ?? null,
      p_note: note ?? null,
    }),
  );
}

export async function ensureLiveRequestPin(requestId: string): Promise<string> {
  return unwrapRpc(supabase.rpc("ensure_request_pin", { p_request_id: requestId }));
}

export async function cancelLiveRequestByProvider(
  requestId: string,
  reasonCode?: string | null,
  note?: string | null,
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("cancel_service_request_by_provider", {
      p_request_id: requestId,
      p_reason_code: reasonCode ?? null,
      p_note: note ?? null,
    }),
  );
}

export async function updateLiveLocation(
  entityType: LiveEntityType,
  entityId: string,
  latitude: number,
  longitude: number,
  options: {
    heading?: number | null;
    speed?: number | null;
    etaMinutes?: number | null;
    distanceKm?: number | null;
    status?: string | null;
    reasonCode?: string | null;
    note?: string | null;
  } = {},
): Promise<string> {
  return unwrapRpc(
    supabase.rpc("provider_update_live_location", {
      p_entity_type: entityType,
      p_entity_id: entityId,
      p_latitude: latitude,
      p_longitude: longitude,
      p_heading: options.heading ?? null,
      p_speed: options.speed ?? null,
      p_eta_minutes: options.etaMinutes ?? null,
      p_distance_km: options.distanceKm ?? null,
      p_status: options.status ?? null,
      p_reason_code: options.reasonCode ?? null,
      p_note: options.note ?? null,
    }),
  );
}