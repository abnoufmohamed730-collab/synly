import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLiveTimelineSync, type LiveSyncStatus } from "../live-sync";
import {
  liveSyncBannerLabel,
  liveSyncBannerIsUrgent,
  resolveLiveSyncBanner,
} from "../live-freshness";

interface FakeTarget {
  listeners: Map<string, Set<() => void>>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  dispatch(type: string): void;
  listenerCount(type: string): number;
}

function createTarget(): FakeTarget {
  const listeners = new Map<string, Set<() => void>>();
  return {
    listeners,
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set();
      set.add(listener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    dispatch(type) {
      for (const listener of [...(listeners.get(type) ?? [])]) listener();
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

describe("createLiveTimelineSync", () => {
  let target: FakeTarget;

  beforeEach(() => {
    vi.useFakeTimers();
    target = createTarget();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (overrides: Partial<Parameters<typeof createLiveTimelineSync>[1]> = {}) => {
    const onResync = vi.fn();
    const onStatusChange = vi.fn();
    const onRetry = vi.fn();
    const sync = createLiveTimelineSync(
      { onResync, onStatusChange, onRetry },
      {
        target,
        isOnline: () => true,
        isVisible: () => true,
        pollIntervalMs: 1_000,
        retryBaseMs: 500,
        retryMaxMs: 2_000,
        resyncDebounceMs: 50,
        ...overrides,
      },
    );
    return { sync, onResync, onStatusChange, onRetry };
  };

  it("tracks the initial connecting state and registers lifecycle listeners", () => {
    const { sync } = setup();

    expect(sync.getStatus()).toBe("connecting");
    expect(sync.isPolling()).toBe(false);
    expect(target.listenerCount("online")).toBe(1);
    expect(target.listenerCount("offline")).toBe(1);
    expect(target.listenerCount("visibilitychange")).toBe(1);
  });

  it("reports live and stops fallback polling while SUBSCRIBED", () => {
    const { sync, onResync, onStatusChange } = setup();

    sync.handleChannelStatus("SUBSCRIBED");
    expect(sync.getStatus()).toBe("live");
    expect(sync.isPolling()).toBe(false);
    expect(onStatusChange).toHaveBeenLastCalledWith("live");

    vi.advanceTimersByTime(60_000);
    expect(onResync).not.toHaveBeenCalled();
  });

  it("falls back to polling and resyncs on CHANNEL_ERROR", () => {
    const { sync, onResync, onStatusChange } = setup();

    sync.handleChannelStatus("SUBSCRIBED");
    onResync.mockClear();

    sync.handleChannelStatus("CHANNEL_ERROR");
    expect(sync.getStatus()).toBe("reconnecting");
    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");
    expect(sync.isPolling()).toBe(true);

    // Debounced row/change resync fires first, then the 1s fallback poll.
    vi.advanceTimersByTime(1_000);
    expect(onResync).toHaveBeenCalledTimes(2);
  });

  it("treats TIMED_OUT and CLOSED as channel failures", () => {
    const { sync, onStatusChange } = setup();

    sync.handleChannelStatus("SUBSCRIBED");
    sync.handleChannelStatus("TIMED_OUT");
    expect(sync.getStatus()).toBe("reconnecting");

    sync.handleChannelStatus("CLOSED");
    expect(sync.getStatus()).toBe("reconnecting");
    expect(onStatusChange).toHaveBeenCalledTimes(2); // live, reconnecting (CLOSED dedupes)
  });

  it("resubscribes with backoff and caps the delay", () => {
    const onRetry = vi.fn();
    const sync = createLiveTimelineSync(
      { onResync: vi.fn(), onRetry },
      {
        target,
        isOnline: () => true,
        pollIntervalMs: 0,
        retryBaseMs: 1_000,
        retryMaxMs: 2_500,
      },
    );

    sync.handleChannelStatus("CHANNEL_ERROR"); // +1000ms
    vi.advanceTimersByTime(1_000);
    expect(onRetry).toHaveBeenCalledTimes(1);

    sync.handleChannelStatus("CHANNEL_ERROR"); // +2000ms
    vi.advanceTimersByTime(2_000);
    expect(onRetry).toHaveBeenCalledTimes(2);

    sync.handleChannelStatus("CHANNEL_ERROR"); // capped at 2500ms
    vi.advanceTimersByTime(2_500);
    expect(onRetry).toHaveBeenCalledTimes(3);

    sync.handleChannelStatus("CHANNEL_ERROR"); // still capped
    vi.advanceTimersByTime(2_499);
    expect(onRetry).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1);
    expect(onRetry).toHaveBeenCalledTimes(4);
  });

  it("resets the backoff after a successful resubscribe", () => {
    const onRetry = vi.fn();
    const sync = createLiveTimelineSync(
      { onResync: vi.fn(), onRetry },
      { target, isOnline: () => true, pollIntervalMs: 0, retryBaseMs: 1_000, retryMaxMs: 2_000 },
    );

    sync.handleChannelStatus("CHANNEL_ERROR");
    vi.advanceTimersByTime(1_000);
    expect(onRetry).toHaveBeenCalledTimes(1);

    sync.handleChannelStatus("SUBSCRIBED");
    expect(sync.getStatus()).toBe("live");

    sync.handleChannelStatus("CHANNEL_ERROR");
    vi.advanceTimersByTime(1_000);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("resyncs immediately and resubscribes when the browser comes back online", () => {
    const { sync, onResync, onRetry } = setup();

    sync.handleChannelStatus("CHANNEL_ERROR");
    onResync.mockClear();
    onRetry.mockClear();

    target.dispatch("online");

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onResync).toHaveBeenCalledTimes(1); // immediate, not waiting for the poll
    expect(sync.isPolling()).toBe(true);
  });

  it("pauses polling while offline and resyncs on the next online/visible transition", () => {
    let online = true;
    let visible = true;
    const { sync, onResync, onRetry } = setup({
      isOnline: () => online,
      isVisible: () => visible,
    });

    sync.handleChannelStatus("SUBSCRIBED");
    sync.handleChannelStatus("CHANNEL_ERROR");
    onResync.mockClear();

    online = false;
    target.dispatch("offline");
    expect(sync.getStatus()).toBe("offline");
    expect(sync.isPolling()).toBe(false);

    vi.advanceTimersByTime(60_000);
    expect(onResync).not.toHaveBeenCalled();

    visible = false;
    target.dispatch("visibilitychange");
    vi.advanceTimersByTime(60_000);
    expect(onResync).not.toHaveBeenCalled();

    online = true;
    visible = true;
    target.dispatch("visibilitychange");
    expect(onResync).toHaveBeenCalledTimes(1);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("resyncs when the tab becomes visible and pauses polling while hidden", () => {
    let visible = true;
    const { sync, onResync } = setup({ isVisible: () => visible });

    sync.handleChannelStatus("SUBSCRIBED");
    sync.handleChannelStatus("CHANNEL_ERROR");
    onResync.mockClear();

    visible = false;
    target.dispatch("visibilitychange");
    vi.advanceTimersByTime(60_000);
    expect(onResync).not.toHaveBeenCalled();

    visible = true;
    target.dispatch("visibilitychange");
    expect(onResync).toHaveBeenCalledTimes(1);
  });

  it("stop() clears timers, listeners and ignores late events", () => {
    const { sync, onResync } = setup();

    sync.handleChannelStatus("CHANNEL_ERROR");
    vi.advanceTimersByTime(1_000);
    const calls = onResync.mock.calls.length;

    sync.stop();

    expect(sync.isPolling()).toBe(false);
    expect(target.listenerCount("online")).toBe(0);
    expect(target.listenerCount("offline")).toBe(0);
    expect(target.listenerCount("visibilitychange")).toBe(0);

    vi.advanceTimersByTime(60_000);
    expect(onResync).toHaveBeenCalledTimes(calls);

    // Late channel/lifecycle events must not resurrect work after unmount.
    sync.handleChannelStatus("SUBSCRIBED");
    expect(sync.getStatus()).toBe("reconnecting");
    target.dispatch("online");
    expect(onResync).toHaveBeenCalledTimes(calls);
  });
});

describe("live sync banner", () => {
  const base = {
    syncStatus: "live" as const,
    freshness: "fresh" as const,
    hasData: true,
    initialLoading: false,
  };

  it("never labels fresh data as live while the connection is down", () => {
    expect(resolveLiveSyncBanner({ ...base, syncStatus: "offline" })).toBe("offline");
    expect(resolveLiveSyncBanner({ ...base, syncStatus: "reconnecting" })).toBe("reconnecting");
    expect(resolveLiveSyncBanner({ ...base, syncStatus: "connecting" })).toBe("reconnecting");
  });

  it("surfaces stale and outdated data separately from connection loss", () => {
    expect(resolveLiveSyncBanner({ ...base, freshness: "stale" })).toBe("stale");
    expect(resolveLiveSyncBanner({ ...base, freshness: "delayed" })).toBe("outdated");
  });

  it("requires data before showing a non-connecting banner", () => {
    expect(resolveLiveSyncBanner({ ...base, hasData: false, initialLoading: true })).toBe("connecting");
    expect(resolveLiveSyncBanner({ ...base, hasData: false, initialLoading: false })).toBe("connecting");
  });

  it("provides bilingual labels and flags urgent banners", () => {
    expect(liveSyncBannerLabel("offline", "en")).toBe("Offline");
    expect(liveSyncBannerLabel("offline", "ar")).toBe("غير متصل");
    expect(liveSyncBannerLabel("reconnecting", "ar")).toBe("جارٍ إعادة الاتصال");
    expect(liveSyncBannerLabel("outdated", "en")).toBe("Data outdated");
    expect(liveSyncBannerIsUrgent("reconnecting")).toBe(true);
    expect(liveSyncBannerIsUrgent("outdated")).toBe(true);
    expect(liveSyncBannerIsUrgent("stale")).toBe(false);
    expect(liveSyncBannerIsUrgent("live")).toBe(false);
  });

  it("keeps the status union exhaustive", () => {
    const statuses: LiveSyncStatus[] = ["connecting", "live", "reconnecting", "offline"];
    expect(statuses).toHaveLength(4);
  });
});