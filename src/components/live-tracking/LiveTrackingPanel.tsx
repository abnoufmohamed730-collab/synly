import { useCallback, useEffect, useRef, useState } from "react";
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

const STATUS_LABELS: Record<string, [string, string]> = {
  pending: ["Pending", "قيد الانتظار"],
  offered: ["Offered", "تم عرض السعر"],
  accepted: ["Accepted", "تم القبول"],
  in_progress: ["In progress", "قيد التنفيذ"],
  completed: ["Completed", "تم التنفيذ"],
  cancelled: ["Cancelled", "أُلغيت"],
};

function statusLabel(status: string, lang: "en" | "ar"): string {
  return STATUS_LABELS[status]?.[lang === "ar" ? 1 : 0] ?? status.replace(/_/g, " ");
}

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
      setError(caught instanceof Error ? caught.message : "Unable to load live tracking");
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
  }, [entityId]);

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
  const connectionMessage =
    connectionBanner === "offline"
      ? lang === "ar"
        ? "أنت غير متصل. ستُعيد المزامنة تلقائياً عند عودة الشبكة."
        : "You are offline. Changes will resync when the connection returns."
      : connectionBanner === "reconnecting"
        ? lang === "ar"
          ? "توقف تحديثات المباشرة أثناء إعادة الاتصال. تظل عرض آخر بيانات متاحة."
          : "Live updates are paused while reconnecting. Your last available data is still shown."
        : lang === "ar"
          ? "التحديثات أقدم من 5 دقائق. حدّث للحصول على أحدث البيانات."
          : "Updates are more than 5 minutes old. Refresh to get the latest.";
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
      toast.error(lang === "ar" ? "أدخل رمز التحقق المكوّن من 4 أرقام" : "Enter the 4-digit verification code");
      return;
    }
    setSubmitting(true);
    try {
      if (action === "start") {
        await transitionLiveRequest(entityId, "in_progress", reasonCode || null, note.trim() || null);
        toast.success(lang === "ar" ? "بدأ التنفيذ" : "Job started");
      } else if (action === "complete") {
        await completeLiveRequestWithPin(entityId, pinInput, reasonCode || null, note.trim() || null);
        toast.success(lang === "ar" ? "تم تأكيد التنفيذ" : "Job completed");
      } else if (isProvider) {
        await cancelLiveRequestByProvider(entityId, reasonCode || null, note.trim() || null);
        toast.success(lang === "ar" ? "تم إلغاء الطلب" : "Request cancelled");
      } else {
        await cancelLiveRequest(entityId, reasonCode || null, note.trim() || null);
        toast.success(lang === "ar" ? "تم إلغاء الطلب" : "Request cancelled");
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
      toast.error(lang === "ar" ? "اختر تقييماً من 1 إلى 5" : "Choose a rating from 1 to 5");
      return;
    }
    setRatingSubmitting(true);
    try {
      await submitLiveRating("service_request", entityId, ratingValue, ratingComment.trim() || null);
      toast.success(lang === "ar" ? "شكراً لك على التقييم" : "Thanks for your feedback");
      await requestLoad();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Unable to submit rating");
    } finally {
      setRatingSubmitting(false);
    }
  };

  const reorder = async () => {
    setReordering(true);
    try {
      const newRequestId = await reorderServiceRequest(entityId);
      toast.success(lang === "ar" ? "تم إنشاء طلب جديد" : "New request created");
      onReordered?.(newRequestId);
      onClose?.();
    } catch (caught) {
      toast.error(caught instanceof Error ? caught.message : "Unable to reorder");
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
              {statusLabel(status, lang)}
            </Badge>
            {request && <Badge variant="secondary" className="capitalize">{t(`userRequests.${request.request_type}`)}</Badge>}
            {request && <Badge variant="secondary" className="capitalize">{request.urgency}</Badge>}
          </div>
          <h2 className="mt-2 text-lg font-semibold text-foreground">
            {isTerminal
              ? lang === "ar"
                ? status === "completed"
                  ? "تم إنجاز الطلب"
                  : "تم إلغاء الطلب"
                : status === "completed"
                  ? "Request completed"
                  : "Request cancelled"
              : lang === "ar"
                ? "تتبع الطلب المباشر"
                : "Live request tracking"}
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
            aria-label={lang === "ar" ? "تحديث بيانات التتبع المباشر" : "Refresh live tracking"}
            title={lang === "ar" ? "تحديث البيانات" : "Refresh data"}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </Button>
          {onClose && (
            <Button variant="ghost" size="icon" onClick={onClose} aria-label={lang === "ar" ? "إغلاق" : "Close"}>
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
                {lang === "ar" ? "تظل عرض آخر بيانات متاحة." : "Showing the last available data."}
              </span>
            )}
          </span>
          <Button variant="outline" size="sm" onClick={() => void requestLoad()} disabled={refreshing}>
            <RefreshCw className={`me-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing
              ? lang === "ar"
                ? "جارٍ التحديث..."
                : "Refreshing..."
              : lang === "ar"
                ? "إعادة المحاولة"
                : "Retry"}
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
            <RefreshCw className={`me-1.5 h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing
              ? lang === "ar"
                ? "جارٍ التحديث..."
                : "Refreshing..."
              : lang === "ar"
                ? "تحديث"
                : "Refresh"}
          </Button>
        </div>
      )}

      {loading && !timeline ? (
        <div className="h-72 animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
      ) : timeline && request && destination ? (
        <>
          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-muted-foreground">{lang === "ar" ? "المسافة المتبقية" : "Remaining distance"}</p>
                <p className="text-lg font-semibold text-foreground">
                  {remainingMeters != null ? formatDistance(remainingMeters / 1000, lang) : "—"}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{lang === "ar" ? "الوصول المتوقع" : "Estimated arrival"}</p>
                <p className="text-lg font-semibold text-foreground">{eta != null ? formatEtaMinutes(eta, lang) : "—"}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{lang === "ar" ? "آخر تحديث" : "Last update"}</p>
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
                  {lang === "ar" ? "سبب التأخير:" : "Delay reason:"} {delayedLabel}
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
                  <p className="text-sm font-semibold text-foreground">{lang === "ar" ? "موقع المندوب المباشر" : "Provider live location"}</p>
                  <p className="text-xs text-muted-foreground">
                    {liveLocation
                      ? lang === "ar"
                        ? "يُشارك الموقع بشكل مستمر أثناء التنفيذ"
                        : "Sharing location continuously while the job is active"
                      : lang === "ar"
                        ? "الموقع متوقف"
                        : "Location sharing paused"}
                  </p>
                </div>
                <Button variant="outline" size="sm" onClick={() => setLiveLocation((value) => !value)}>
                  <RefreshCw className="me-1.5 h-3.5 w-3.5" />
                  {liveLocation ? (lang === "ar" ? "إيقاف مؤقت" : "Pause") : (lang === "ar" ? "استكمال" : "Resume")}
                </Button>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {canStart && (
                  <Button onClick={() => openAction("start")} className="bg-blue-600 text-white hover:bg-blue-500">
                    <CheckCircle2 className="me-1.5 h-4 w-4" />
                    {lang === "ar" ? "بدء التنفيذ" : "Start job"}
                  </Button>
                )}
                {canComplete && (
                  <Button onClick={() => openAction("complete")} className="bg-green-600 text-white hover:bg-green-500">
                    <CheckCircle2 className="me-1.5 h-4 w-4" />
                    {lang === "ar" ? "إكمال والرقم المرجعي" : "Complete & verify PIN"}
                  </Button>
                )}
                {canCancel && (
                  <Button variant="destructive" onClick={() => openAction("cancel")}>
                    <X className="me-1.5 h-4 w-4" />
                    {lang === "ar" ? "إلغاء الطلب" : "Cancel request"}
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
                      ? lang === "ar"
                        ? "بانتظار وصول المندوب"
                        : "Waiting for the provider"
                      : lang === "ar"
                        ? "جارٍ تنفيذ الطلب"
                        : "Provider is working on the request"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {latest?.note ?? (lang === "ar" ? "ستحدّث المساحة الحالية هنا تلقائياً." : "Live updates will appear here automatically.")}
                  </p>
                </div>
                {canCancel && (
                  <Button variant="outline" onClick={() => openAction("cancel")}>
                    <X className="me-1.5 h-4 w-4" />
                    {lang === "ar" ? "إلغاء" : "Cancel"}
                  </Button>
                )}
              </div>
            </section>
          )}

          {!isProvider && !isActive && !isTerminal && (
            <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <p className="text-sm font-semibold text-foreground">
                {lang === "ar"
                  ? "بانتظار قبول أحد المندوبين للطلب"
                  : "Waiting for a provider to accept this request"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {lang === "ar"
                  ? "ستظهر تحديثات الموقع والمحادثة هنا تلقائياً بعد القبول."
                  : "Live location and chat will appear here once a provider accepts."}
              </p>
              {canCancel && (
                <Button variant="outline" className="mt-3" onClick={() => openAction("cancel")}>
                  <X className="me-1.5 h-4 w-4" />
                  {lang === "ar" ? "إلغاء الطلب" : "Cancel request"}
                </Button>
              )}
            </section>
          )}

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-foreground">{lang === "ar" ? "سجل الأنشطة" : "Activity log"}</h3>
              <Clock className="h-4 w-4 text-muted-foreground" />
            </div>
            <ol className="mt-2 space-y-2">
              {activity.slice(0, 8).map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="text-foreground">
                      {item.from_status ? `${statusLabel(item.from_status, lang)} → ` : ""}
                      {statusLabel(item.to_status, lang)}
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
                <h3 className="text-sm font-semibold text-foreground">{lang === "ar" ? "رمز التحقق" : "Verification PIN"}</h3>
                <Pin className="h-4 w-4 text-muted-foreground" />
              </div>
              {pin ? (
                <>
                  <p dir="ltr" className="mt-2 text-center font-mono text-2xl font-bold tracking-[0.35em] text-foreground">
                    {pin}
                  </p>
                  <p className="mt-1 text-center text-[11px] text-muted-foreground">
                    {pinConsumed
                      ? lang === "ar"
                        ? "تم استخدامه"
                        : "Used"
                      : lang === "ar"
                        ? "اشترك الرمز مع الطرف الآخر عند التسليم"
                        : "Share this code with the other party at handover"}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {lang === "ar" ? "لم يُصدّر رمز بعد" : "No PIN issued yet"}
                </p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
              <h3 className="text-sm font-semibold text-foreground">{lang === "ar" ? "التقييم" : "Rating"}</h3>
              {existingRating ? (
                <div className="mt-2 flex items-start gap-2">
                  <div className="flex gap-0.5 text-amber-400">
                    {Array.from({ length: 5 }, (_, index) => (
                      <Star key={index} className={`h-4 w-4 ${index < existingRating.rating ? "fill-current" : ""}`} />
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">{existingRating.comment ?? (lang === "ar" ? "بدون تعليق" : "No comment")}</p>
                </div>
              ) : showRatingForm ? (
                <div className="mt-2 space-y-2">
                  <div className="flex gap-1" role="group" aria-label={lang === "ar" ? "التقييم" : "Rating"}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setRatingValue(value)}
                        aria-label={`${value} ${lang === "ar" ? "نجمات" : "stars"}`}
                        className={`rounded-lg p-1 ${value <= ratingValue ? "text-amber-400" : "text-muted-foreground"}`}
                      >
                        <Star className={`h-5 w-5 ${value <= ratingValue ? "fill-current" : ""}`} />
                      </button>
                    ))}
                  </div>
                  <Textarea
                    value={ratingComment}
                    onChange={(event) => setRatingComment(event.target.value)}
                    placeholder={lang === "ar" ? "تعليق اختياري" : "Optional comment"}
                    rows={2}
                    className="resize-none"
                  />
                  <Button size="sm" onClick={() => void submitRating()} disabled={ratingSubmitting || ratingValue < 1}>
                    {ratingSubmitting ? (lang === "ar" ? "جارٍ الإرسال..." : "Submitting...") : lang === "ar" ? "إرسال التقييم" : "Submit rating"}
                  </Button>
                </div>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">
                  {isTerminal
                    ? lang === "ar"
                      ? "التقييم متاح بعد الإكمال"
                      : "Rating becomes available after completion"
                    : lang === "ar"
                      ? "يُطلب التقييم بعد إكمال الطلب"
                      : "Rating is requested after completion"}
                </p>
              )}
            </div>
          </section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-foreground">{lang === "ar" ? "المحادثة المباشرة" : "Live chat"}</h3>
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
                  ? lang === "ar"
                    ? "ملخص الطلب"
                    : "Request summary"
                  : lang === "ar"
                    ? "ملخص الإلغاء"
                    : "Cancellation summary"}
              </h3>
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{lang === "ar" ? "Created" : "Created"}</dt>
                  <dd className="text-foreground">{absoluteTime(request.created_at, lang)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{lang === "ar" ? "Updated" : "Updated"}</dt>
                  <dd className="text-foreground">{absoluteTime(terminalEvent?.created_at ?? request.updated_at, lang)}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">{lang === "ar" ? "Reason / note" : "Reason / note"}</dt>
                  <dd className="text-foreground">
                    {terminalEvent?.metadata?.reason_code
                      ? `${reasonLabel(String(terminalEvent.metadata.reason_code), lang)}${terminalEvent.metadata.note ? ` — ${String(terminalEvent.metadata.note)}` : ""}`
                      : (lang === "ar" ? "لا يوجد" : "None")}
                  </dd>
                </div>
                {acceptedOffer && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{lang === "ar" ? "Agreed price" : "Agreed price"}</dt>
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
                    {reordering ? (lang === "ar" ? "جارٍ إنشاء الطلب..." : "Creating...") : (lang === "ar" ? "طلب مرة أخرى" : "Request again")}
                  </Button>
                )}
                <Button variant="outline" onClick={onClose}>
                  {lang === "ar" ? "إغلاق" : "Close"}
                </Button>
              </div>
            </section>
          )}

          {isTerminal && !isProvider && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 p-3 text-xs text-muted-foreground">
              <span>{lang === "ar" ? "تم إيقاف تحديث الموقع تلقائياً." : "Live location streaming stopped."}</span>
              <Button variant="ghost" size="sm" onClick={() => void requestLoad()}>
                <RefreshCw className="me-1.5 h-3.5 w-3.5" />
                {lang === "ar" ? "تحديث" : "Refresh"}
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-muted-foreground">
          {lang === "ar" ? "لا يمكن تحميل بيانات الطلب." : "Unable to load request data."}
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
                ? lang === "ar"
                  ? "بدء التنفيذ"
                  : "Start job"
                : action === "complete"
                  ? lang === "ar"
                    ? "إكمال والرقم المرجعي"
                    : "Complete & verify PIN"
                  : lang === "ar"
                    ? "إلغاء الطلب"
                    : "Cancel request"}
            </DialogTitle>
            <DialogDescription>
              {action === "start"
                ? lang === "ar"
                  ? "أضف سبباً اختيارياً أو هدفاً قبل بدء العمل."
                  : "Add an optional reason or note before starting work."
                : action === "complete"
                  ? lang === "ar"
                    ? "أدخل رمز التحقق 4 أرقام لتأكيد الإنجاز."
                    : "Enter the 4-digit code to confirm completion."
                  : lang === "ar"
                    ? "سيُغلق الطلب ويُوقف تدفق الموقع المباشر."
                    : "This will close the request and stop live location streaming."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label>{lang === "ar" ? "سبب سريع" : "Quick reason"}</Label>
              <Select value={reasonCode} onValueChange={(value) => setReasonCode(value as LiveReasonCode)}>
                <SelectTrigger>
                  <SelectValue placeholder={lang === "ar" ? "اختر سبباً" : "Choose a reason"} />
                </SelectTrigger>
                <SelectContent>
                  {[
                    { code: "traffic_delay", en: "Traffic / courier delay", ar: "زحمة مرور أو تأخير المندوب" },
                    { code: "waiting_part", en: "Waiting for spare part", ar: "في انتظار توفر قطعة الغيار" },
                    { code: "inspection_appointment", en: "Inspection / appointment confirmation", ar: "تأكيد موعد الفحص أو الاستلام" },
                    { code: "cancellation", en: "Order/request cancellation reason", ar: "سبب إلغاء الطلب" },
                  ].map((reason) => (
                    <SelectItem key={reason.code} value={reason.code}>
                      {lang === "ar" ? reason.ar : reason.en}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {action === "complete" && (
              <div className="space-y-2">
                <Label htmlFor="completion-pin">{lang === "ar" ? "رمز التحقق (4 أرقام)" : "Verification code (4 digits)"}</Label>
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
              <Label htmlFor="action-note">{lang === "ar" ? "ملاحظة اختيارية" : "Optional note"}</Label>
              <Textarea
                id="action-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                placeholder={lang === "ar" ? "أضف أي تفاصيل..." : "Add any details..."}
                rows={3}
              />
            </div>

            {action === "complete" && pin && (
              <p className="flex items-start gap-2 rounded-lg bg-blue-400/10 p-2 text-xs text-blue-200">
                <Pin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {lang === "ar"
                  ? "الرمز الظاهر في بطاقة التحقق هو نفسه الذي أدخله المندوب."
                  : "The code shown in the verification card is the same code entered here."}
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
              {lang === "ar" ? "رجوع" : "Back"}
            </Button>
            <Button
              onClick={requestCancel}
              disabled={submitting || (action === "complete" && !isValidPin(pinInput))}
              className={action === "cancel" ? "bg-red-600 text-white hover:bg-red-500" : "bg-blue-600 text-white hover:bg-blue-500"}
            >
              {submitting
                ? lang === "ar"
                  ? "جارٍ التنفيذ..."
                  : "Working..."
                : action === "start"
                  ? lang === "ar"
                    ? "بدء"
                    : "Start"
                  : lang === "ar"
                    ? "متابعة إلى التأكيد"
                    : "Continue to confirmation"}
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
                ? lang === "ar"
                  ? "تأكيد إكمال الطلب"
                  : "Confirm completion"
                : lang === "ar"
                  ? "تأكيد إلغاء الطلب"
                  : "Confirm cancellation"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {action === "complete"
                ? lang === "ar"
                  ? "سيُغلق الطلب بعد التحقق من الرمز. لا يمكن التراجع عن هذا الإجراء."
                  : "This will close the request after PIN verification. This cannot be undone."
                : lang === "ar"
                  ? "سيُغلق الطلب ويوقف تدفق الموقع المباشر. لا يمكن التراجع عن هذا الإجراء."
                  : "This will close the request and stop live location streaming. This cannot be undone."}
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
            <AlertDialogCancel disabled={submitting}>{lang === "ar" ? "رجوع" : "Back"}</AlertDialogCancel>
            <AlertDialogAction
              disabled={submitting}
              onClick={(event) => {
                event.preventDefault();
                void submitAction();
              }}
            >
              {submitting
                ? lang === "ar"
                  ? "جارٍ التنفيذ..."
                  : "Working..."
                : lang === "ar"
                  ? "تأكيد"
                  : "Confirm"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}