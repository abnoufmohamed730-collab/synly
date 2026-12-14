import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseMock } from "./helpers/mock-supabase";

vi.mock("../../integrations/supabase/client", async () => {
  const { supabaseMock } = await import("./helpers/mock-supabase");
  return { supabase: supabaseMock };
});

import { subscribeToLiveTimeline } from "../live-order-service";

interface FakeChannel {
  on: (event: string, config: { table?: string }, callback: () => void) => FakeChannel;
  subscribe: (callback?: (status: string) => void) => Promise<string>;
  unsubscribe: () => Promise<void>;
  emitStatus: (status: string) => void;
  emitRow: (table: string) => void;
  subscribeCalls: number;
}

function createFakeChannel(): FakeChannel {
  const rowHandlers: Array<{ table?: string; callback: () => void }> = [];
  let statusCallback: ((status: string) => void) | undefined;

  const channel: FakeChannel = {
    on: (_event, config, callback) => {
      rowHandlers.push({ table: config?.table, callback });
      return channel;
    },
    subscribe: (callback) => {
      if (callback) statusCallback = callback;
      channel.subscribeCalls += 1;
      return Promise.resolve("SUBSCRIBED");
    },
    unsubscribe: vi.fn(async () => undefined),
    emitStatus: (status) => statusCallback?.(status),
    emitRow: (table) => {
      for (const handler of rowHandlers) {
        if (handler.table === table) handler.callback();
      }
    },
    subscribeCalls: 0,
  };

  return channel;
}

interface FakeTarget {
  listeners: Map<string, Set<() => void>>;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  dispatch(type: string): void;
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
  };
}

type MockedSupabase = typeof supabaseMock & {
  channel: (name: string) => FakeChannel;
  removeChannel: (channel: FakeChannel) => Promise<unknown>;
};

const mockedSupabase = supabaseMock as unknown as MockedSupabase;

let channels: FakeChannel[];
let target: FakeTarget;

beforeEach(() => {
  vi.useFakeTimers();
  supabaseMock.reset();
  channels = [];
  target = createTarget();
  mockedSupabase.channel = vi.fn(() => {
    const channel = createFakeChannel();
    channels.push(channel);
    return channel;
  });
  mockedSupabase.removeChannel = vi.fn(async (channel: FakeChannel) => {
    // Mirror Supabase: removeChannel detaches the realtime subscription.
    await channel.unsubscribe();
    return { data: null, error: null };
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const setupSubscription = (
  onChange: () => void,
  overrides: Partial<{
    target: FakeTarget;
    isOnline: () => boolean;
    isVisible: () => boolean;
    onStatusChange: (status: string) => void;
    pollIntervalMs: number;
    retryBaseMs: number;
    resyncDebounceMs: number;
  }> = {},
) =>
  subscribeToLiveTimeline("service_request", "r1", onChange, {
    target,
    isOnline: () => true,
    isVisible: () => true,
    pollIntervalMs: 1_000,
    retryBaseMs: 60_000,
    resyncDebounceMs: 50,
    ...overrides,
  });

describe("subscribeToLiveTimeline resilience", () => {
  it("subscribes, ignores initial SUBSCRIBED and detaches everything on unmount", () => {
    const onChange = vi.fn();
    const unsubscribe = setupSubscription(onChange);
    const channel = channels[0];

    expect(channel.subscribeCalls).toBe(1);
    channel.emitStatus("SUBSCRIBED");
    // The panel owns the initial fetch; a first SUBSCRIBED must not duplicate it.
    expect(onChange).not.toHaveBeenCalled();

    unsubscribe();

    expect(channel.unsubscribe).toHaveBeenCalled();
    expect(mockedSupabase.removeChannel).toHaveBeenCalledWith(channel);

    vi.advanceTimersByTime(60_000);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("falls back to polling and resyncs on CHANNEL_ERROR, then stops on cleanup", () => {
    const onChange = vi.fn();
    const onStatusChange = vi.fn();
    const unsubscribe = setupSubscription(onChange, { onStatusChange });
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitStatus("CHANNEL_ERROR");

    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");
    expect(channel.subscribeCalls).toBe(1); // retry not due yet (60s base)

    vi.advanceTimersByTime(50);
    expect(onChange).toHaveBeenCalledTimes(1); // debounced resync

    vi.advanceTimersByTime(950); // 1s fallback poll
    expect(onChange).toHaveBeenCalledTimes(2);

    unsubscribe();

    expect(channel.unsubscribe).toHaveBeenCalled();
    expect(mockedSupabase.removeChannel).toHaveBeenCalledWith(channel);

    const count = onChange.mock.calls.length;
    vi.advanceTimersByTime(60_000);
    expect(onChange).toHaveBeenCalledTimes(count);

    // Late statuses after cleanup must not resurrect polling or state updates.
    channel.emitStatus("CHANNEL_ERROR");
    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");
  });

  it("resubscribes and resyncs immediately when the browser comes online", () => {
    const onChange = vi.fn();
    const unsubscribe = setupSubscription(onChange, { retryBaseMs: 1_000 });
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitStatus("CHANNEL_ERROR");
    const count = onChange.mock.calls.length;

    target.dispatch("online");

    expect(channel.subscribeCalls).toBe(2); // immediate resubscribe
    expect(onChange).toHaveBeenCalledTimes(count + 1); // immediate flush, not the 1s poll

    channel.emitStatus("SUBSCRIBED");
    vi.advanceTimersByTime(50);
    expect(onChange).toHaveBeenCalledTimes(count + 1); // online flush already reconciled

    unsubscribe();
  });

  it("resyncs on becoming visible and pauses fallback polling while hidden", () => {
    let visible = true;
    const onChange = vi.fn();
    const unsubscribe = setupSubscription(onChange, { isVisible: () => visible, retryBaseMs: 120_000 });
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitStatus("CHANNEL_ERROR");

    target.dispatch("visibilitychange"); // still visible: flush + resubscribe
    expect(onChange).toHaveBeenCalledTimes(1);

    visible = false;
    target.dispatch("visibilitychange"); // hidden: stop polling
    const hiddenCount = onChange.mock.calls.length;
    vi.advanceTimersByTime(60_000);
    expect(onChange).toHaveBeenCalledTimes(hiddenCount);

    visible = true;
    target.dispatch("visibilitychange"); // visible: immediate resync + resubscribe
    expect(onChange).toHaveBeenCalledTimes(hiddenCount + 1);
    expect(channel.subscribeCalls).toBe(3); // one per visible recovery

    unsubscribe();
  });

  it("treats TIMED_OUT and CLOSED as channel failures", () => {
    const onStatusChange = vi.fn();
    const onChange = vi.fn();
    const unsubscribe = setupSubscription(onChange, { onStatusChange });
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitStatus("TIMED_OUT");
    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");

    channel.emitStatus("CLOSED");
    expect(onStatusChange).toHaveBeenLastCalledWith("reconnecting");

    vi.advanceTimersByTime(1_000);
    expect(onChange).toHaveBeenCalledTimes(2); // debounce + one poll

    unsubscribe();
  });

  it("coalesces row events into a single debounced resync", () => {
    const onChange = vi.fn();
    const unsubscribe = setupSubscription(onChange);
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitRow("live_order_updates");
    channel.emitRow("live_order_updates");
    channel.emitRow("order_messages");

    expect(onChange).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(onChange).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it("keeps the original three-argument signature working with default polling", () => {
    const onChange = vi.fn();
    // Original signature: no options object, so defaults (20s poll, 2s retry)
    // and the real window/navigator probes are exercised.
    const unsubscribe = subscribeToLiveTimeline("service_request", "r1", onChange);
    const channel = channels[0];

    channel.emitStatus("SUBSCRIBED");
    channel.emitStatus("CHANNEL_ERROR");

    // Default debounce is 300ms; default fallback poll is 20s.
    vi.advanceTimersByTime(20_000);
    expect(onChange.mock.calls.length).toBeGreaterThanOrEqual(2);

    unsubscribe();
    expect(channel.unsubscribe).toHaveBeenCalled();
  });
});