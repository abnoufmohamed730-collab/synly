/**
 * Shared Supabase realtime (postgres_changes) subscription helper.
 *
 * Debounces notifications so a burst of row changes (e.g. live location pings)
 * collapses into a single callback, and guarantees cleanup removes the channel.
 */

import { supabase } from "../integrations/supabase/client";

export interface RealtimeChangeOptions {
  channelName: string;
  table: string;
  /** Postgres filter, e.g. `request_id=eq.<uuid>`. */
  filter?: string;
  /** Called with the changed rows (or the event payload) after a short debounce. */
  onChange: (payload: unknown) => void;
  debounceMs?: number;
}

export type RealtimeCleanup = () => void;

export function subscribePostgresChanges(options: RealtimeChangeOptions): RealtimeCleanup {
  const { channelName, table, filter, onChange, debounceMs = 250 } = options;
  let timer: number | undefined;

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(onChange, debounceMs);
  };

  const channel = supabase.channel(`${channelName}:${crypto.randomUUID()}`);
  channel
    .on("postgres_changes", { event: "*", schema: "public", table, filter }, schedule)
    .subscribe();

  return () => {
    if (timer !== undefined) window.clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}
