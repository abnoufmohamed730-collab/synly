import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  Pin,
  RefreshCw,
  Star,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../../context/language-context-instance";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { LiveChat } from "./LiveChat";
import { LiveTrackingMap } from "./LiveTrackingMap";
import {
  buildActivity,
  freshness,
  latestUpdate,
  formatDistance,
  formatEtaMinutes,
  formatUpdateAge,
  isValidPin,
  reasonLabel,
  type LiveReasonCode,
  type LiveStatusEvent,
} from "../../lib/live-order";
import { haversineMeters } from "../../lib/routing";
import { resolveLiveSyncBanner, liveSyncBannerIsUrgent, liveSyncBannerLabel } from "../../lib/live-freshness";
import { reasonKey, statusLabel } from "../../lib/translations/live-tracking";
import type { LiveSyncStatus } from "../../lib/live-sync";
import {
  cancelLiveRequest,
  cancelLiveRequestByProvider,
  completeLiveRequestWithPin,
  ensureLiveRequestPin,
  fetchLiveTimeline,
  markLiveMessagesRead,
  reorderServiceRequest,
  sendLiveMessage,
  subscribeToLiveTimeline,
  transitionLiveRequest,
  submitLiveRating,
  toLiveTrackingErrorMessage,
  updateLiveLocation,
  type LiveTimeline,
} from "../../services/live-order-service";

const REASON_CODES: LiveReasonCode[] = [
  "traffic_delay",
  "waiting_part",
  "inspection_appointment",
  "cancellation",
];

function reasonFromEvents(events: LiveStatusEvent[]): string | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const code = events[index]?.metadata?.reason_code;
    if (typeof code === "string") return code;
  }
  return null;
}

function absoluteTime(iso: string | null, lang: "en" | "ar"): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(lang === "ar" ? "ar-EG" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export interface LiveTrackingPanelProps {
  entityId: string;
  role: "customer" | "provider";
  onClose?: () => void;
  onReordered?: (newRequestId: string) => void;
}

export function LiveTrackingPanel({ entityId, role, onClose, onReordered }: LiveTrackingPanelProps) {
  const { t, lang } = useLanguage();

  // Latest translator for async callbacks (geolocation), so error copy stays
  // current without re-registering the position watcher on every language change.
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  const [timeline, setTimeline] = useState<LiveTimeline | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<LiveSyncStatus>("connecting");
  const [refreshing, setRefreshing] = useState(false);

  const [action, setAction] = useState<"start" | "complete" | "cancel" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [reasonCode, setReasonCode] = useState<LiveReasonCode | "">("");
  const [note, setNote] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [ratingValue, setRatingValue] = useState(0);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingSubmitting, setRatingSubmitting] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [liveLocation, setLiveLocation] = useState(true);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const ensuredPinFor = useRef<string | null>(null);
  // Guards state writes from a previous entity_id / unmounted component and
  // coalesces overlapping refetches (poll + Realtime + manual refresh).
  const activeEntityRef = useRef<string | null>(entityId);
  const inFlightRef = useRef(false);
  const queuedRef = useRef(false);

  const requestLoad = useCallback(async () => {
    if (activeEntityRef.current !== entityId) return;
    if (inFlightRef.current) {
      queuedRef.current = true;
      return;
    }
    inFlightRef.current = true;
    setRefreshing(true);
    setLoading(true);
    try {
      const next = await fetchLiveTimeline("service_request", entityId);
      if (activeEntityRef.current !== entityId) return;
      setTimeline(next);
      setError(null);
    } catch (caught) {
      if (activeEntityRef.current !== entityId) return;
      setError(caught instanceof Error ? caught.message : t("liveTracking.loadTrackingFallback"));
    } finally {
      if (activeEntityRef.current === entityId) {
        setLoading(false);
        setRefreshing(false);
        inFlightRef.current = false;
        if (queuedRef.current) {
          queuedRef.current = false;
          void requestLoad();
        }
      }
    }
  }, [entityId, t]);

  useEffect(() => {
    activeEntityRef.current = entityId;
    void requestLoad();
    // Realtime + lifecycle (online/offline/visibilitychange) + fallback polling
    // are owned by the service subscription; cleanup removes the channel and
    // every timer/listener it created.
    const unsubscribe = subscribeToLiveTimeline("service_request", entityId, requestLoad, {
      onStatusChange: setSyncStatus,
    });
    return () => {
      activeEntityRef.current = null;
      unsubscribe();
    };
  }, [entityId, requestLoad]);

  useEffect(() => {
    void markLiveMessagesRead("service_request", entityId).catch(() => undefined);
  }, [entityId]);

  const request = timeline?.request ?? null;
  const latest = latestUpdate(timeline?.updates ?? []);
  const status = request?.status ?? latest?.status ?? "pending";
  const isActive = status === "accepted" || status === "in_progress";
  const isTerminal = status === "completed" || status === "cancelled";
  const isProvider = role === "provider";
  const canStart = isProvider && status === "accepted";
  const canComplete = isProvider && status === "in_progress";
  const canCancel = isActive || (!isProvider && (status === "pending" || status === "offered"));

  const provider =
    latest?.latitude != null && latest?.longitude != null
      ? { lat: latest.latitude, lng: latest.longitude, heading: latest.heading }
      : null;
  const destination = request ? { lat: request.latitude, lng: request.longitude } : null;

  const acceptedOffer = timeline?.offers.find((offer) => offer.status === "accepted") ?? null;
  const eta = latest?.eta_minutes ?? acceptedOffer?.estimated_arrival_minutes ?? null;
  const remainingMeters = latest?.distance_km != null
    ? latest.distance_km * 1000
    : provider && destination
      ? haversineMeters(provider, destination)
      : null;
  const freshnessIso = latest?.created_at ?? request?.updated_at ?? null;
  const freshnessState = freshness(freshnessIso);
  const connectionBanner = resolveLiveSyncBanner({
    syncStatus,
    freshness: freshnessState,
    hasData: timeline !== null,
    initialLoading: loading && !timeline,
  });
  const connectionLabel = liveSyncBannerLabel(connectionBanner, lang);
  const showConnectionBanner = liveSyncBannerIsUrgent(connectionBanner);
  const connectionMessage = useMemo(
    () =>
      connectionBanner === "offline"
        ? t("liveTracking.bannerOffline")
        : connectionBanner === "reconnecting"
          ? t("liveTracking.bannerReconnecting")
          : t("liveTracking.bannerOutdated"),
    [connectionBanner, t],
  );
  const dotClass =
    connectionBanner === "live"
      ? "bg-green-400"
      : connectionBanner === "offline" || connectionBanner === "outdated"
        ? "bg-red-400"
        : "bg-amber-400";
  const badgeClass =
    connectionBanner === "live"
      ? "border-green-400/30 bg-green-400/10 text-green-300"
      : connectionBanner === "offline" || connectionBanner === "outdated"
        ? "border-red-400/30 bg-red-400/10 text-red-200"
        : "border-amber-400/30 bg-amber-400/10 text-amber-200";
  const delayedCode = latest?.reason_code ?? reasonFromEvents(timeline?.events ?? []);
  const delayedLabel = delayedCode ? reasonLabel(delayedCode, lang) : null;

  const activity = buildActivity(timeline?.events ?? [], timeline?.updates ?? []);
  const terminalEvent = [...(timeline?.events ?? [])].reverse().find((event) => event.to_status === status) ?? null;
  const pin = timeline?.code?.pin ?? null;
  const pinConsumed = Boolean(timeline?.code?.consumed_at);

  useEffect(() => {
    if (!isProvider || !isActive || !navigator.geolocation) return;
    let alive = true;

    const sendPosition = async (coords: GeolocationCoordinates) => {
      if (!alive) return;
      try {
        await updateLiveLocation("service_request", entityId, coords.latitude, coords.longitude, {
          heading:
            coords.heading != null && Number.isFinite(coords.heading)
              ? ((Math.round(coords.heading) % 360) + 360) % 360
              : null,
          etaMinutes: eta,
          status,
        });
        await requestLoad();
      } catch (caught) {
        // Surface telemetry validation feedback; otherwise retry on the next GPS fix.
        const mapped = toLiveTrackingErrorMessage(caught, tRef.current);
        const raw = caught instanceof Error ? caught.message : String(caught);
        if (mapped !== raw) toast.error(mapped);
      }
    };

    void navigator.geolocation.getCurrentPosition(
      (position) => void sendPosition(position.coords),
      () => undefined,
      { enableHighAccuracy: true, timeout: 10_000 },
    );
    const watchId = navigator.geolocation.watchPosition(
      (position) => void sendPosition(position.coords),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 15_000 },
    );

    return () => {
      alive = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [isProvider, isActive, entityId, eta, status, requestLoad]);

  useEffect(() => {
    if (!isProvider || !isActive || ensuredPinFor.current === entityId) return;
    if (timeline?.code && !timeline.code.consumed_at) return;
    ensuredPinFor.current = entityId;
    void ensureLiveRequestPin(entityId)
      .then(() => requestLoad())
      .catch(() => {
        ensuredPinFor.current = null;
      });
  }, [isProvider, isActive, timeline?.code, entityId, requestLoad]);

  const openAction = (next: "start" | "complete" | "cancel") => {
    setAction(next);
    setConfirming(false);
    setReasonCode("");
    setNote("");
    setPinInput("");
  };

  const submitAction = async () => {
    if (!action) return;
    if (action === "complete" && !isValidPin(pinInput)) {
      toast.error(t("liveTracking.toastPinError"));
      return;
    }
    setSubmitting(true);
    try {
      if (action === "start") {
        await transitionLiveRequest(entityId, "in_progress", reasonCode || null, note.trim() || null);
        toast.success(t("liveTracking.toastStarted"));
      } else if (action === "complete") {
        await completeLiveRequestWithPin(entityId, pinInput, reasonCode || null, note.trim() || null);
        toast.success(t("liveTracking.toastCompleted"));
      } else if (isProvider) {
        await cancelLiveRequestByProvider(entityId, reasonCode || null, note.trim() || null);
        toast.success(t("liveTracking.titleCancelled"));
      } else {
        await cancelLiveRequest(entityId, reasonCode || null, note.trim() || null);
        toast.success(t("liveTracking.titleCancelled"));
      }
      setAction(null);
      setConfirming(false);
      await requestLoad();
    } catch (caught) {
      toast.error(toLiveTrackingErrorMessage(caught, t));
    } finally {
      setSubmitting(false);
    }
  };

  const requestCancel = () => {
    if (action === "complete" || action === "cancel") setConfirming(true);
    else void submitAction();
  };

  const sendMessage = async (body: string, latitude?: number | null, longitude?: number | null) => {
    await sendLiveMessage("service_request", entityId, body, latitude ?? null, longitude ?? null);
    await requestLoad();
  };

  const submitRating = async () => {
    if (ratingValue < 1) {
      toast.error(t("liveTracking.toastRatingPrompt"));
      return;
    }
    setRatingSubmitting(true);
    try {
      await submitLiveRating("service_request", entityId, ratingValue, ratingComment.trim() || null);
      toast.success(t("liveTracking.toastRatingThanks"));
      await requestLoad();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : t("liveTracking.ratingErrorFallback"));
    } finally {
      setRatingSubmitting(false);
    }
  };

  const reorder = async () => {
    setReordering(true);
    try {
      const newRequestId = await reorderServiceRequest(entityId);
      toast.success(t("liveTracking.toastRequestAgain"));
      onReordered?.(newRequestId);
      onClose?.();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : t("liveTracking.reorderErrorFallback"));
    } finally {
      setReordering(false);
    }
  };

  const existingRating = timeline?.rating ?? null;
  const showRatingForm = isTerminal && !isProvider && status === "completed" && !existingRating;

  return (
    <div className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="border-blue-400/30 bg-blue-400/10 text-blue-300">
              {statusLabel(t, status)}
            </Badge>
            {request && <Badge variant="secondary" className="capitalize">{t(`userRequests.${request.request_type}`)}</Badge>}
            {request && <Badge variant="secondary" className="capitalize">{request.urgency}</Badge>}
          </div>
          <h2 className="mt-2 text-lg font-semibold text-foreground">
            {isTerminal ? (
              status === "completed" ? (
                t("liveTracking.titleCompleted")
              ) : (
                t("liveTracking.titleCancelled")
              )
            ) : (
              t("liveTracking.title")
            )}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {timeline?.center?.name ?? (request ? t("screens.serviceCenter") : "")}
            {timeline?.center?.phone_e164 && (
              <a href={`tel:${timeline.center.phone_e164}`} className="ms-2 inline-flex items-center gap-1 text-blue-300 hover:text-blue-200">
                <Phone className="h-3.5 w-3.5" />
                {timeline.center.phone_e164}
              </a>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void requestLoad()}
            disabled={refreshing}
            aria-label={t("liveTracking.refresh")}
            title={t("liveTracking.refreshTooltip")}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={t("liveTracking.close")}>
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200">
          <span className="min-w-0">
            {error}
            {timeline && (
              <span className="mt-1 block text-xs text-amber-100/80">
                {t("liveTracking.showingStaleData")}
              </span>
            )}
          </span>
          <Button variant="outline" size="sm" onClick={() => void requestLoad()} disabled={refreshing}>
            <RefreshCw className={`me-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
            {refreshing
              ? t("liveTracking.refreshing")
              : t("liveTracking.retry")}
          </Button>
        </div>
      )}

      {showConnectionBanner && (
        <div
          role="status"
          className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-200"
        >
          <span className="flex items-start gap-2">
            {connectionBanner === "offline" ? (
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{connectionMessage}</span>
          </span>
          <Button variant="outline" size="sm" onClick={() => void requestLoad()} disabled={refreshing}>
            <RefreshCw className={`me-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
            {refreshing
              ? t("liveTracking.refreshing")
              : t("liveTracking.refreshShort")}
          </Button>
        </div>
      )}

      {loading && !timeline ? (
        <div className="h-72 animate-pulse motion-reduce:animate-none rounded-xl border border-white/10 bg-white/[0.03]" />
      ) : timeline && request && destination ? (
        <>
          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">{t("liveTracking.remainingDistance")}</p>
                <p className="text-lg font-semibold text-foreground">
                  {remainingMeters != null ? formatDistance(remainingMeters / 1000, lang) : "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("liveTracking.estimatedArrival")}</p>
                <p className="text-lg font-semibold text-foreground">{eta != null ? formatEtaMinutes(eta, lang) : "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{t("liveTracking.lastUpdate")}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-sm text-foreground">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                  <span>{formatUpdateAge(freshnessIso, lang)}</span>
                  <Badge variant="outline" className={badgeClass}>
                    {connectionLabel}
                  </Badge>
                </p>
              </div>
            </div>
            {delayedLabel && (
              <p className="mt-2 flex items-start gap-2 rounded-lg bg-amber-400/10 p-2 text-xs text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  {t("liveTracking.delayReasonPrefix")} {delayedLabel}
                  {latest?.note ? ` — ${latest.note}` : ""}
                </span>
              </p>
            )}
            {request.address && (
              <p className="mt-2 flex items-start gap-2 text-xs text-muted-foreground">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {request.address}
              </p>
            )}
          </section>

          <div className="h-64 overflow-hidden rounded-xl border border-white/10 sm:h-80">
            <LiveTrackingMap
              provider={provider}
              destination={destination}
              etaMinutes={eta}
              remainingMeters={remainingMeters}
              freshnessIso={freshnessIso}
              syncStatus={syncStatus}
              theme={document.documentElement.classList.contains("dark") ? "dark" : "light"}
              recenterNonce={recenterNonce}
              delayedLabel={delayedLabel}
              onRecenter={() => setRecenterNonce((value) => value + 1)}
            />
          </div>

          {isProvider && isActive && (
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">{t("liveTracking.providerLiveLocation")}</p>
                  <p className="text-xs text-muted-foreground">
                    {liveLocation
                      ? t("liveTracking.locationSharingActive")
                      : t("liveTracking.locationSharingPaused")}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setLiveLocation((value) => !value)}>
                  <RefreshCw className="me-1.5 h-3.5 w-3.5" />
                  {liveLocation ? (t("liveTracking.pause")) : (t("liveTracking.resume"))}
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {canStart && (
                  <Button onClick={() => openAction("start")} className="bg-blue-600 text-white hover:bg-blue-500">
                    <CheckCircle2 className="me-1.5 h-4 w-4" />
                    {t("liveTracking.startJob")}
                  </Button>
                )}
                {canComplete && (
                  <Button onClick={() => openAction("complete")} className="bg-green-600 text-white hover:bg-green-500">
                    <CheckCircle2 className="me-1.5 h-4 w-4" />
                    {t("liveTracking.completeVerifyPin")}
                  </Button>
                )}
                {canCancel && (
                  <Button variant="destructive" onClick={() => openAction("cancel")}>
                    <X className="me-1.5 h-4 w-4" />
                    {t("liveTracking.cancelRequest")}
                  </Button>
                )}
              </div>
            </section>
          )}

          {!isProvider && isActive && (
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {status === "accepted"
                      ? t("liveTracking.waitingForProvider")
                      : t("liveTracking.providerWorking")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {latest?.note ?? (t("liveTracking.liveUpdatesHere"))}
                  </p>
                </div>
                {canCancel && (
                  <Button variant="outline" onClick={() => openAction("cancel")}>
                    <X className="me-1.5 h-4 w-4" />
                    {t("liveTracking.cancel")}
                  </Button>
                )}
              </div>
            </section>
          )}

          {!isProvider && !isActive && !isTerminal && (
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="text-sm font-semibold text-foreground">
                {t("liveTracking.waitingForAcceptance")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("liveTracking.acceptanceHint")}
              </p>
              {canCancel && (
                <Button variant="outline" className="mt-3" onClick={() => openAction("cancel")}>
                  <X className="me-1.5 h-4 w-4" />
                  {t("liveTracking.cancelRequest")}
                </Button>
              )}
            </section>
          )}

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{t("liveTracking.activityLog")}</h3>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </div>
            <ol className="mt-2 space-y-2">
              {activity.slice(0, 8).map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="text-foreground">
                      {item.from_status ? `${statusLabel(t, item.from_status)} → ` : ""}
                      {statusLabel(t, item.to_status)}
                    </p>
                    {(item.reason_code || item.note) && (
                      <p className="text-muted-foreground">
                        {item.reason_code ? reasonLabel(item.reason_code, lang) : ""}
                        {item.reason_code && item.note ? " — " : ""}
                        {item.note}
                      </p>
                    )}
                  </div>
                  <time className="shrink-0 text-muted-foreground" dateTime={item.at}>
                    {formatUpdateAge(item.at, lang)}
                  </time>
                </li>
              ))}
              {activity.length === 0 && <li className="text-xs text-muted-foreground">—</li>}
            </ol>
          </section>

          <section className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">{t("liveTracking.verificationPin")}</h3>
                <Pin className="h-4 w-4 text-muted-foreground" />
              </div>
              {pin ? (
                <>
                  <p dir="ltr" className="mt-2 text-center font-mono text-2xl font-bold tracking-[0.35em] text-foreground">
                    {pin}
                  </p>
                  <p className="mt-1 text-center text-[11px] text-muted-foreground">
                    {pinConsumed
                      ? t("liveTracking.pinUsed")
                      : t("liveTracking.pinShareHint")}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("liveTracking.pinNotIssued")}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <h3 className="text-sm font-semibold text-foreground">{t("liveTracking.rating")}</h3>
              {existingRating ? (
                <div className="mt-2 flex items-start gap-2">
                  <div className="flex gap-0.5 text-amber-400">
                    {Array.from({ length: 5 }, (_, index) => (
                      <Star key={index} className={`h-4 w-4 ${index < existingRating.rating ? "fill-current" : ""}`} />
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{existingRating.comment ?? (t("liveTracking.noComment"))}</p>
                </div>
              ) : showRatingForm ? (
                <div className="mt-2 space-y-2">
                  <div className="flex gap-1" role="group" aria-label={t("liveTracking.rating")}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setRatingValue(value)}
                        aria-label={`t("liveTracking.stars", { count: value })`}
                        className={`rounded-lg p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${value <= ratingValue ? "text-amber-400" : "text-muted-foreground"}`}
                      >
                        <Star className={`h-5 w-5 ${value <= ratingValue ? "fill-current" : ""}`} />
                      </button>
                    ))}
                  </div>
                  <Textarea
                    value={ratingComment}
                    onChange={(event) => setRatingComment(event.target.value)}
                    placeholder={t("liveTracking.ratingCommentPlaceholder")}
                    rows={2}
                    className="resize-none"
                  />
                  <Button size="sm" onClick={() => void submitRating()} disabled={ratingSubmitting || ratingValue < 1}>
                    {ratingSubmitting ? (t("liveTracking.submittingRating")) : t("liveTracking.submitRating")}
                  </Button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {isTerminal
                    ? t("liveTracking.ratingAvailableAfterCompletion")
                    : t("liveTracking.ratingRequestedAfterCompletion")}
                </p>
              )}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-foreground">{t("liveTracking.liveChat")}</h3>
            <div className="h-[340px]">
              <LiveChat
                messages={timeline.messages}
                readOnly={isTerminal}
                onSend={(body, latitude, longitude) => sendMessage(body, latitude, longitude)}
                sending={submitting}
              />
            </div>
          </section>

          {isTerminal && (
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
              <h3 className="text-base font-semibold text-foreground">
                {status === "completed"
                  ? t("liveTracking.summary")
                  : t("liveTracking.cancellationSummary")}
              </h3>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t("liveTracking.created")}</dt>
                  <dd className="text-foreground">{absoluteTime(request.created_at, lang)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t("liveTracking.updated")}</dt>
                  <dd className="text-foreground">{absoluteTime(terminalEvent?.created_at ?? request.updated_at, lang)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{t("liveTracking.reasonNote")}</dt>
                  <dd className="text-foreground">
                    {terminalEvent?.metadata?.reason_code
                      ? `${reasonLabel(String(terminalEvent.metadata.reason_code), lang)}${terminalEvent.metadata.note ? ` — ${String(terminalEvent.metadata.note)}` : ""}`
                      : (t("liveTracking.none"))}
                  </dd>
                </div>
                {acceptedOffer && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{t("liveTracking.agreedPrice")}</dt>
                    <dd className="text-foreground">
                      {Number(acceptedOffer.price).toFixed(2)} {acceptedOffer.currency}
                    </dd>
                  </div>
                )}
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                {!isProvider && status === "completed" && (
                  <Button onClick={() => void reorder()} disabled={reordering}>
                    <RefreshCw className="me-1.5 h-4 w-4" />
                    {reordering ? (t("liveTracking.creatingRequest")) : (t("liveTracking.requestAgain"))}
                  </Button>
                )}
                <Button variant="outline" onClick={onClose}>
                  {t("liveTracking.close")}
                </Button>
              </div>
            </section>
          )}

          {isTerminal && !isProvider && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 p-3 text-xs text-muted-foreground">
              <span>{t("liveTracking.locationStreamingStopped")}</span>
              <Button variant="ghost" size="sm" onClick={() => void requestLoad()}>
                <RefreshCw className="me-1.5 h-3.5 w-3.5" />
                {t("liveTracking.refreshShort")}
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-muted-foreground">
          {t("liveTracking.loadError")}
        </div>
      )}

      <Dialog
        open={action !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAction(null);
            setConfirming(false);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {action === "start"
                ? t("liveTracking.startJob")
                : action === "complete"
                  ? t("liveTracking.completeVerifyPin")
                  : t("liveTracking.cancelRequest")}
            </DialogTitle>
            <DialogDescription>
              {action === "start"
                ? t("liveTracking.startDesc")
                : action === "complete"
                  ? t("liveTracking.completeDesc")
                  : t("liveTracking.confirmCancelDialogDesc")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label>{t("liveTracking.quickReason")}</Label>
              <Select value={reasonCode} onValueChange={(value) => setReasonCode(value as LiveReasonCode)}>
                <SelectTrigger>
                  <SelectValue placeholder={t("liveTracking.chooseReason")} />
                </SelectTrigger>
                <SelectContent>
                  {REASON_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {t(reasonKey(code))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {action === "complete" && (
              <div className="space-y-2">
                <Label htmlFor="completion-pin">{t("liveTracking.verificationCodeLabel")}</Label>
                <Input
                  id="completion-pin"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinInput}
                  onChange={(event) => setPinInput(event.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="0000"
                  autoComplete="off"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="action-note">{t("liveTracking.noteLabel")}</Label>
              <Textarea
                id="action-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={t("liveTracking.notePlaceholder")}
                rows={3}
              />
            </div>

            {action === "complete" && pin && (
              <p className="flex items-start gap-2 rounded-lg bg-blue-400/10 p-2 text-xs text-blue-200">
                <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {t("liveTracking.pinSameCodeHint")}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setAction(null);
                setConfirming(false);
              }}
              disabled={submitting}
            >
              {t("liveTracking.back")}
            </Button>
            <Button
              onClick={requestCancel}
              disabled={submitting || (action === "complete" && !isValidPin(pinInput))}
              className={action === "cancel" ? "bg-red-600 text-white hover:bg-red-500" : "bg-blue-600 text-white hover:bg-blue-500"}
            >
              {submitting
                ? t("liveTracking.working")
                : action === "start"
                  ? t("liveTracking.start")
                  : t("liveTracking.continueToConfirmation")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirming} onOpenChange={(open) => {
        if (!open) setConfirming(false);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {action === "complete"
                ? t("liveTracking.confirmCompletion")
                : t("liveTracking.confirmCancellation")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "complete"
                ? t("liveTracking.confirmCompletionDesc")
                : t("liveTracking.confirmCancellationDesc")}
              {(reasonCode || note.trim()) && (
                <span className="mt-2 block">
                  {reasonCode ? reasonLabel(reasonCode, lang) : ""}
                  {reasonCode && note.trim() ? " — " : ""}
                  {note.trim()}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t("liveTracking.back")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                void submitAction();
              }}
            >
              {submitting
                ? t("liveTracking.working")
                : t("liveTracking.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}