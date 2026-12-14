/**
 * Framework-free resilience controller for Supabase Realtime timeline streams.
 *
 * It owns the three things that are easy to leak or lose when a channel drops:
 *
 * - a debounced resync request for incoming changes,
 * - a fallback polling interval used only while Realtime is not live, and
 * - an exponential-backoff resubscribe attempt.
 *
 * The controller never touches Supabase or React directly: callers inject the
 * channel lifecycle (`handleChannelStatus`) and the resync/retry callbacks, and
 * every timer/listener is released by `stop()` (or by the component cleanup).
 *
 * Expected Supabase channel statuses (from `channel.subscribe(cb)`):
 * SUBSCRIBED, CHANNEL_ERROR, TIMED_OUT, CLOSED.
 */

export type LiveSyncStatus = "connecting" | "live" | "reconnecting" | "offline";

export interface SyncTarget {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface LiveSyncOptions {
  /** Fallback poll interval while Realtime is not live (default 20s). */
  pollIntervalMs?: number;
  /** First resubscribe backoff delay (default 2s). */
  retryBaseMs?: number;
  /** Backoff ceiling (default 30s). */
  retryMaxMs?: number;
  /** Debounce for resync requests caused by row events (default 300ms). */
  resyncDebounceMs?: number;
  /** Connectivity probe; defaults to `navigator.onLine`. */
  isOnline?: () => boolean;
  /** Visibility probe; defaults to `document.visibilityState === "visible"`. */
  isVisible?: () => boolean;
  /** Event target for browser lifecycle events; defaults to `window`. */
  target?: SyncTarget | null;
  /** Re-subscribe the channel (called on retry/online/visible recovery). */
  onRetry?: () => void;
}

export interface LiveSyncHandlers {
  /** Request a fresh timeline fetch (coalesced by the caller). */
  onResync: () => void;
  /** Optional resubscribe hook (called on retry/online/visible recovery). */
  onRetry?: () => void;
  /** Optional connection-state sink for UI indicators. */
  onStatusChange?: (status: LiveSyncStatus) => void;
}

export interface LiveTimelineSync {
  /** Feed a Supabase channel status into the controller. */
  handleChannelStatus(status: string): void;
  /** Browser came back online. */
  handleOnline(): void;
  /** Browser went offline. */
  handleOffline(): void;
  /** Browser visibility changed; caller should pass the current visibility state. */
  handleVisibilityChange(): void;
  /** Queue a resync (debounced). */
  scheduleResync(): void;
  /** Release timers, listeners and any pending work. Idempotent. */
  stop(): void;
  getStatus(): LiveSyncStatus;
  /** True while the fallback poll timer is armed. */
  isPolling(): boolean;
}

const DEFAULT_POLL_INTERVAL_MS = 20_000;
const DEFAULT_RETRY_BASE_MS = 2_000;
const DEFAULT_RETRY_MAX_MS = 30_000;
const DEFAULT_RESYNC_DEBOUNCE_MS = 300;

const CHANNEL_FAILURE_STATUSES = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

type Timer = ReturnType<typeof setTimeout>;

export function createLiveTimelineSync(
  handlers: LiveSyncHandlers,
  options: LiveSyncOptions = {},
): LiveTimelineSync {
  const isOnline =
    options.isOnline ??
    (() => {
      if (typeof navigator === "undefined") return true;
      // `navigator.onLine` is a boolean in browsers; treat a missing value as
      // online so non-browser/test environments don't get stuck offline.
      return navigator.onLine !== false;
    });
  const isVisible =
    options.isVisible ??
    (() => (typeof document === "undefined" ? true : document.visibilityState === "visible"));
  const target = options.target ?? (typeof window === "undefined" ? null : window);
  const pollIntervalMs = Math.max(0, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS);
  const retryBaseMs = Math.max(0, options.retryBaseMs ?? DEFAULT_RETRY_BASE_MS);
  const retryMaxMs = Math.max(retryBaseMs, options.retryMaxMs ?? DEFAULT_RETRY_MAX_MS);
  const resyncDebounceMs = Math.max(0, options.resyncDebounceMs ?? DEFAULT_RESYNC_DEBOUNCE_MS);

  let stopped = false;
  let channelLive = false;
  let everSubscribed = false;
  let wasDegraded = false;
  let retryAttempt = 0;
  let status: LiveSyncStatus = isOnline() ? "connecting" : "offline";

  let debounceTimer: Timer | undefined;
  let retryTimer: Timer | undefined;
  let pollTimer: Timer | undefined;

  const clearDebounce = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer);
      debounceTimer = undefined;
    }
  };

  const clearRetry = () => {
    if (retryTimer !== undefined) {
      clearTimeout(retryTimer);
      retryTimer = undefined;
    }
  };

  const clearPoll = () => {
    if (pollTimer !== undefined) {
      clearTimeout(pollTimer);
      pollTimer = undefined;
    }
  };

  const emitStatus = (next: LiveSyncStatus) => {
    if (stopped || next === status) return;
    status = next;
    handlers.onStatusChange?.(next);
  };

  const emitCurrentStatus = () => {
    if (stopped) return;
    const next: LiveSyncStatus = !isOnline()
      ? "offline"
      : channelLive
        ? "live"
        : everSubscribed
          ? "reconnecting"
          : "connecting";
    emitStatus(next);
  };

  const startPoll = () => {
    clearPoll();
    if (stopped || !isOnline() || channelLive || pollIntervalMs <= 0) return;
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      if (stopped) return;
      handlers.onResync();
      if (!channelLive && isOnline()) startPoll();
    }, pollIntervalMs);
  };

  const flushResync = () => {
    if (stopped) return;
    clearDebounce();
    handlers.onResync();
  };

  const scheduleResync = () => {
    if (stopped) return;
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined;
      if (stopped) return;
      handlers.onResync();
    }, resyncDebounceMs);
  };

  const scheduleRetry = () => {
    if (stopped) return;
    clearRetry();
    if (retryBaseMs <= 0) return;
    const delay = Math.min(retryBaseMs * 2 ** retryAttempt, retryMaxMs);
    retryAttempt += 1;
    retryTimer = setTimeout(() => {
      retryTimer = undefined;
      if (stopped) return;
      handlers.onRetry?.();
    }, delay);
  };

  const handleOnline = () => {
    if (stopped || !isOnline()) return;
    clearRetry();
    retryAttempt = 0;
    if (channelLive) {
      clearPoll();
      emitCurrentStatus();
      flushResync();
      return;
    }
    // The online path already performs an immediate resync/resubscribe, so the
    // later SUBSCRIBED status must not schedule a duplicate fetch.
    wasDegraded = false;
    emitCurrentStatus();
    handlers.onRetry?.();
    flushResync();
    startPoll();
  };

  const handleOffline = () => {
    if (stopped) return;
    channelLive = false;
    wasDegraded = true;
    // Polling a dead network only burns requests; online/visibility recovery
    // will re-arm it.
    clearPoll();
    clearRetry();
    clearDebounce();
    emitCurrentStatus();
  };

  const handleVisibilityChange = () => {
    if (stopped) return;
    if (isVisible()) {
      flushResync();
      if (!channelLive && isOnline()) {
        handlers.onRetry?.();
        startPoll();
      }
      return;
    }
    // Hidden tabs do not need a fallback poll or a pending change resync;
    // the visible transition resyncs.
    clearPoll();
    clearDebounce();
  };

  const handleChannelStatus = (rawStatus: string) => {
    if (stopped) return;
    const next = rawStatus.toUpperCase();
    everSubscribed = true;

    if (next === "SUBSCRIBED") {
      const recovering = wasDegraded;
      channelLive = true;
      everSubscribed = true;
      wasDegraded = false;
      clearRetry();
      retryAttempt = 0;
      emitCurrentStatus();
      clearPoll();
      if (recovering) {
        scheduleResync();
      }
      return;
    }

    if (CHANNEL_FAILURE_STATUSES.has(next)) {
      channelLive = false;
      wasDegraded = true;
      emitCurrentStatus();
      // Refetch so the UI stops presenting the gap as live, then fall back to
      // polling and backoff-resubscribing until the channel comes back.
      scheduleResync();
      scheduleRetry();
      startPoll();
    }
  };

  const handleVisibilityEvent = () => {
    handleVisibilityChange();
  };

  if (target) {
    target.addEventListener("online", handleOnline);
    target.addEventListener("offline", handleOffline);
    target.addEventListener("visibilitychange", handleVisibilityEvent);
  }

  emitCurrentStatus();
  // Arm a short safety poll while the channel is still connecting. It is
  // cleared as soon as the channel goes live, so a healthy stream costs no
  // polling; if the socket never subscribes, the timeline still refreshes.
  startPoll();

  return {
    handleChannelStatus,
    handleOnline,
    handleOffline,
    handleVisibilityChange,
    scheduleResync,
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearDebounce();
      clearRetry();
      clearPoll();
      if (target) {
        target.removeEventListener("online", handleOnline);
        target.removeEventListener("offline", handleOffline);
        target.removeEventListener("visibilitychange", handleVisibilityEvent);
      }
    },
    getStatus: () => status,
    isPolling: () => pollTimer !== undefined,
  };
}