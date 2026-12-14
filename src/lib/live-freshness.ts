/**
 * Pure selectors that decide how stale/live the tracking UI should present
 * itself. Keeping this free of React lets the panel and the map overlay share
 * one rule, and makes the "never present stale data as live" behavior testable.
 */

import type { Freshness } from "./live-order";
import type { LiveSyncStatus } from "./live-sync";

export type LiveSyncBanner =
  | "live"
  | "stale"
  | "outdated"
  | "reconnecting"
  | "offline"
  | "connecting";

export interface LiveSyncBannerInput {
  syncStatus: LiveSyncStatus;
  freshness: Freshness;
  hasData: boolean;
  initialLoading: boolean;
}

/**
 * Connection takes precedence over data age: if Realtime is down or the browser
 * is offline, the panel must not label the current snapshot as live even when
 * the snapshot itself is fresh.
 */
export function resolveLiveSyncBanner(input: LiveSyncBannerInput): LiveSyncBanner {
  if (input.initialLoading && !input.hasData) return "connecting";
  if (input.syncStatus === "offline") return "offline";
  if (input.syncStatus === "reconnecting") return "reconnecting";
  if (!input.hasData) return "connecting";
  if (input.freshness === "delayed") return "outdated";
  if (input.freshness === "stale") return "stale";
  if (input.syncStatus !== "live") return "reconnecting";
  return "live";
}

const BANNER_LABELS: Record<LiveSyncBanner, [string, string]> = {
  live: ["Live", "مباشر"],
  stale: ["Stale data", "بيانات قديمة"],
  outdated: ["Data outdated", "بيانات غير محدّثة"],
  reconnecting: ["Reconnecting", "جارٍ إعادة الاتصال"],
  offline: ["Offline", "غير متصل"],
  connecting: ["Connecting", "جارٍ الاتصال"],
};

export function liveSyncBannerLabel(banner: LiveSyncBanner, lang: "en" | "ar"): string {
  return BANNER_LABELS[banner][lang === "ar" ? 1 : 0];
}

export function liveSyncBannerIsUrgent(banner: LiveSyncBanner): boolean {
  return banner === "offline" || banner === "outdated" || banner === "reconnecting";
}