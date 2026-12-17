import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../context/language-context-instance";
import { useAuth } from "../context/auth-context-instance";
import { Sidebar } from "../components/sidebar";
import { LanguageSwitcher } from "../components/language-switcher";
import { MapComponent } from "../components/MapComponent";
import batteryArt from "../assets/services/battery.png";
import diagnosticsArt from "../assets/services/diagnostics.png";
import fuelDeliveryArt from "../assets/services/fuel-delivery.png";
import lockoutArt from "../assets/services/lockout.png";
import mechanicalArt from "../assets/services/mechanical.png";
import roadsideArt from "../assets/services/roadside-assistance.png";
import sparePartsArt from "../assets/services/spare-parts.png";
import tireChangeArt from "../assets/services/tire-change.png";
import towingArt from "../assets/services/towing.png";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { getCustomerRequests, searchNearbyCenters, subscribeToCustomerRequestChanges, type NearbyCenter, type ServiceRequest } from "../services/request-service";
import { Menu, Car, Search, Navigation, Plus, ArrowRight, ChevronUp, RotateCw } from "lucide-react";
import { cn } from "../lib/utils";
import { useBottomOverlayHeight } from "../hooks/use-bottom-overlay-height";
import { toast } from "sonner";

// ── Consolidated card / tile styling ─────────────────────────────────────────
// Shared base classes keep cards and tiles visually consistent across dark
// slate surfaces, lime accents, and service illustrations.

const SERVICE_CARD_BASE =
  "group relative rounded-2xl border border-white/10 bg-white/5 p-4 text-left backdrop-blur-xl transition-all duration-300 ease-out hover:border-lime-500/40 hover:bg-white/10";

const SERVICE_CARD_HERO =
  "border-[#D8F338]/30 bg-gradient-to-br from-[#D8F338]/15 via-[#C8EE2B]/5 to-transparent hover:border-[#D8F338]/60 hover:from-[#D8F338]/20";

const QUICK_TILE_BASE =
  "flex flex-col items-center gap-1.5 rounded-xl border border-white/5 bg-white/5 p-3 transition-all duration-200 ease-out hover:border-lime-500/30 hover:bg-white/10";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500/50 focus-visible:ring-offset-2";

export function UserMapDashboardPage() {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [openNow, setOpenNow] = useState("all");
  const [sheetExpanded, setSheetExpanded] = useState(true);
  const [position, setPosition] = useState<{ lat: number; lng: number }>({ lat: 31.2001, lng: 29.9187 });
  const [centers, setCenters] = useState<NearbyCenter[]>([]);
  const [activeRequest, setActiveRequest] = useState<ServiceRequest | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const sheetCardRef = useRef<HTMLDivElement>(null);
  const bottomOverlayHeight = useBottomOverlayHeight(sheetCardRef, sheetExpanded);

  // Memoized static configs — stable references across re-renders.
  const quickActions = useMemo(
    () => [
      { key: "map.towing", image: towingArt },
      { key: "map.battery", image: batteryArt },
      { key: "map.tire", image: tireChangeArt },
      { key: "map.fuel", image: fuelDeliveryArt },
      { key: "map.lockout", image: lockoutArt },
      { key: "map.mechanical", image: mechanicalArt },
    ],
    [],
  );

  const statusTranslationKeys = useMemo(
    () => ({
      pending: "ops.pending",
      offered: "ops.offered",
      accepted: "ops.accepted",
      in_progress: "ops.inProgress",
      completed: "ops.completed",
      cancelled: "ops.cancelled",
    }),
    [],
  );

  // ── Nearby center search (debounced, with clean teardown) ──────────────────
  useEffect(() => {
    if (!position) return;
    let active = true;
    setNearbyLoading(true);
    const timer = window.setTimeout(() => {
      searchNearbyCenters({
        latitude: position.lat,
        longitude: position.lng,
        radiusKm: 20,
        serviceType,
        openNow: openNow === "all" ? null : openNow === "open",
        query: search,
      })
        .then((results) => {
          if (active) setCenters(results);
        })
        .catch(() => {
          if (active) toast.error(t("shops.loadError"));
        })
        .finally(() => {
          if (active) setNearbyLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [position, serviceType, openNow, search, t]);

  // ── Active request refresh on user change (clean teardown via active flag) ─
  useEffect(() => {
    if (!user) return;
    let active = true;
    const refreshActiveRequest = async () => {
      try {
        const requests = await getCustomerRequests(user.id);
        if (active)
          setActiveRequest(
            requests.find((request) =>
              ["pending", "offered", "accepted", "in_progress"].includes(request.status),
            ) ?? null,
          );
      } catch {
        if (active) toast.error(t("screens.activeRequestLoadFailed"));
      }
    };
    void refreshActiveRequest();
    return () => {
      active = false;
    };
  }, [user?.id, t]);

  // ── Subscribe to customer request changes (unsubscribe on unmount) ─────────
  useEffect(() => {
    if (!user) return;
    return subscribeToCustomerRequestChanges(user.id, () => {
      void getCustomerRequests(user.id).then((requests) => {
        const nextActive =
          requests.find((request) =>
            ["pending", "offered", "accepted", "in_progress"].includes(request.status),
          ) ?? null;
        setActiveRequest((current) =>
          current?.id === nextActive?.id ? current : nextActive,
        );
      }).catch((error: Error) => toast.error(error.message));
    });
  }, [user?.id]);

  // ── Memoized event handlers ────────────────────────────────────────────────
  const handleLocate = useCallback(() => {
    setSheetExpanded(false);
  }, []);

  const handleMapDragStart = useCallback(() => {
    setSheetExpanded(false);
  }, []);

  const handleSearch = useCallback(() => {
    if (position) return;
    if (!navigator.geolocation) {
      toast.error(t("shops.locationUnavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPosition({ lat: coords.latitude, lng: coords.longitude }),
      () => toast.error(t("shops.locationPermission")),
    );
  }, [position, t]);

  return (
    <div className="relative h-screen overflow-hidden bg-[#090A0F]">
      {/* Ambient glows */}
      <div className="ambient-glow float-slow -top-32 -left-32 h-96 w-96 bg-lime-600/15" />
      <div className="ambient-glow float-slower top-1/3 -right-32 h-96 w-96 bg-lime-500/10" />

      {/* Map */}
      <MapComponent
        zoom={12}
        centers={centers}
        onUserLocation={setPosition}
        onLocate={handleLocate}
        onMapDragStart={handleMapDragStart}
        userPosition={position}
        bottomOverlayHeight={bottomOverlayHeight}
      />

      {/* Top-left: hamburger + language switcher */}
      <div className="absolute top-4 start-4 z-30 flex items-center gap-2">
        <button
          onClick={() => setSidebarOpen(true)}
          className={cn(
            "glass-btn h-10 w-10 shadow-lg touch-manipulation",
            FOCUS_RING,
            "interactive-scale",
          )}
          aria-label={t("screens.openMenu")}
        >
          <Menu className="h-5 w-5" />
        </button>
        <LanguageSwitcher />
      </div>

      {/* Top-right: mode badge + avatar */}
      <div className="absolute top-4 end-4 z-30 flex items-center gap-2">
        <Badge
          variant="outline"
          className="gap-1.5 border-lime-500/30 bg-lime-500/10 px-3 py-1.5 text-xs font-semibold text-lime-400 backdrop-blur-xl shadow-lg"
        >
          <Car className="h-3.5 w-3.5" />
          {t("common.userMode")}
        </Badge>
        <div
          className={cn("glass-btn h-10 w-10 rounded-full shadow-lg touch-manipulation", FOCUS_RING, "interactive-scale")}
        >
          <span className="text-sm font-bold text-lime-300">
            {user?.businessName?.charAt(0).toUpperCase() || "A"}
          </span>
        </div>
      </div>

      {activeRequest && (
        <div className="absolute top-20 inset-x-4 z-40 mx-auto max-w-md glass-sheet rounded-2xl border border-lime-400/20 p-4 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-lime-300">
                {t("screens.activeRequest")}
              </p>
              <p className="mt-1 truncate font-semibold text-white">
                {t(`userRequests.${activeRequest.request_type}`)} ·
                {statusTranslationKeys[activeRequest.status]
                  ? t(statusTranslationKeys[activeRequest.status])
                  : activeRequest.status.replace(/_/g, " ")}
              </p>
              <p className="text-xs text-slate-300">
                {t("screens.offersReceived", { count: activeRequest.offers?.length ?? 0 })}
              </p>
            </div>
            <Button
              size="sm"
              onClick={() => navigate("/user/requests")}
              className={cn("shrink-0 bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] text-[#090A0B] hover:from-[#E2FF5A] hover:to-[#D6F24A] touch-manipulation", FOCUS_RING, "interactive-scale")}
            >
              {t("common.track")}
            </Button>
          </div>
        </div>
      )}

      {/* Bottom sheet */}
      <div
        className={`absolute inset-x-0 bottom-0 z-30 p-3 md:p-5 transition-all duration-400 ease-out ${
          sheetExpanded
            ? "translate-y-0 opacity-100 pointer-events-auto"
            : "translate-y-[calc(100%-72px)] opacity-100 pointer-events-auto"
        }`}
      >
        <div className="mx-auto max-w-4xl">
          {/* Drag handle / expand pill */}
          <button
            onClick={() => setSheetExpanded((v) => !v)}
            className={cn(
              "mx-auto mb-3 flex h-6 w-16 items-center justify-center rounded-full bg-lime-600/25 transition-colors hover:bg-lime-600/35 interactive-scale touch-manipulation",
              FOCUS_RING,
            )}
            aria-label={sheetExpanded ? t("screens.collapsePanel") : t("screens.expandPanel")}
            aria-pressed={sheetExpanded}
            data-testid="dashboard-sheet-expand"
          >
            <ChevronUp
              className={cn(
                "h-4 w-4 text-lime-300 transition-transform duration-400 ease-out",
                sheetExpanded ? "rotate-0" : "rotate-180",
              )}
            />
          </button>

          <div ref={sheetCardRef} className="glass-sheet rounded-3xl p-4 md:p-5">
            {/* Greeting */}
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h1 className="text-xl font-bold text-white md:text-2xl">
                  {t("screens.welcomeBack", { name: user?.businessName?.split(" ")[0] || "there" })}
                </h1>
                <p className="text-sm text-slate-400">{t("map.subtitle")}</p>
              </div>
              <Button
                onClick={() => navigate("/user/requests")}
                className={cn(
                  "hidden sm:inline-flex bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] hover:from-[#E2FF5A] hover:to-[#D6F24A] text-[#090A0B] touch-manipulation",
                  FOCUS_RING,
                  "interactive-scale",
                )}
              >
                <Plus className="h-4 w-4 me-2" />
                {t("common.newRequest")}
              </Button>
            </div>

            {/* Bottom sheet grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Large card: Roadside Assistance */}
              <button
                onClick={() => navigate("/user/requests")}
                className={cn(
                  SERVICE_CARD_BASE,
                  SERVICE_CARD_HERO,
                  "md:col-span-2 interactive-scale touch-manipulation overflow-hidden",
                  FOCUS_RING,
                )}
                aria-label={t("map.roadside")}
                data-testid="dashboard-service-card-roadside"
              >
                <div className="absolute -right-8 -top-8 h-32 w-32 rounded-full bg-lime-500/10 blur-2xl transition-all group-hover:bg-lime-500/20" />
                <div className="flex items-center gap-4 pr-20 sm:pr-32 lg:pr-40">
                  <div className="relative z-10 min-w-0 flex-1">
                    <p className="text-lg font-bold text-white">{t("map.roadside")}</p>
                    <p className="text-sm text-slate-400">{t("map.roadsideDesc")}</p>
                  </div>
                  <div className="relative z-10 flex shrink-0 items-center gap-2 rounded-full bg-[#D8F338]/20 px-4 py-2 text-sm font-semibold text-[#D8F338] transition-colors group-hover:bg-[#D8F338]/30">
                    {t("map.roadsideCta")}
                    <ArrowRight className="h-4 w-4 rtl:-scale-x-100" />
                  </div>
                  <div className="pointer-events-none absolute inset-y-0 right-0 z-0 flex w-16 items-center justify-end pr-2 sm:w-24 lg:w-28">
                    <img
                      src={roadsideArt}
                      alt=""
                      aria-hidden="true"
                      draggable={false}
                      className="max-h-full max-w-full object-contain opacity-90"
                    />
                  </div>
                </div>
              </button>

              {/* Spare Parts Orders */}
              <button
                onClick={() => navigate("/user/shops")}
                className={cn(SERVICE_CARD_BASE, "interactive-scale touch-manipulation", FOCUS_RING)}
                aria-label={t("map.spareParts")}
                data-testid="dashboard-service-card-spare-parts"
              >
                <div className="relative flex items-center gap-3 pr-16">
                  <div className="min-w-0">
                    <p className="font-semibold text-white">{t("map.spareParts")}</p>
                    <p className="text-xs text-slate-400">{t("map.sparePartsDesc")}</p>
                  </div>
                  <img
                    src={sparePartsArt}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none absolute -bottom-4 -right-4 h-24 w-36 object-contain opacity-90"
                  />
                </div>
              </button>

              {/* Diagnostics & Inspection */}
              <button
                onClick={() => navigate("/user/shops")}
                className={cn(SERVICE_CARD_BASE, "interactive-scale touch-manipulation", FOCUS_RING)}
                aria-label={t("map.diagnostics")}
                data-testid="dashboard-service-card-diagnostics"
              >
                <div className="relative flex items-center gap-3 pr-16">
                  <div className="min-w-0">
                    <p className="font-semibold text-white">{t("map.diagnostics")}</p>
                    <p className="text-xs text-slate-400">{t("map.diagnosticsDesc")}</p>
                  </div>
                  <img
                    src={diagnosticsArt}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="pointer-events-none absolute -bottom-4 -right-4 h-24 w-36 object-contain opacity-90"
                  />
                </div>
              </button>
            </div>

            {/* Quick actions row */}
            <div className="mt-4 grid grid-cols-3 sm:grid-cols-6 gap-2">
              {quickActions.map((action) => (
                <button
                  key={action.key}
                  onClick={() => navigate("/user/requests")}
                  className={cn(QUICK_TILE_BASE, "interactive-scale touch-manipulation", FOCUS_RING)}
                  aria-pressed="false"
                  aria-label={t(action.key)}
                  data-testid={cn(`dashboard-quick-tile-${action.key.split(".").pop()}`)}
                >
                  <img
                    src={action.image}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    className="h-12 w-12 object-contain mb-1"
                  />
                  <span className="text-[11px] font-medium text-slate-300">{t(action.key)}</span>
                </button>
              ))}
            </div>

            {/* Search and service filters */}
            <div className="relative mt-4">
              <Search className="absolute start-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <Input
                type="text"
                placeholder={t("map.searchPlaceholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="glass-input h-12 ps-11 pe-12 text-sm placeholder:text-slate-500"
              />
              <button
                onClick={handleSearch}
                disabled={nearbyLoading}
                aria-label={t("common.search")}
                aria-busy={nearbyLoading}
                data-testid="dashboard-search-button"
                className={cn(
                  "absolute end-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[#090A0B] shadow-lg shadow-lime-500/30 transition-all duration-200 ease-out disabled:opacity-60 disabled:cursor-not-allowed touch-manipulation",
                  nearbyLoading
                    ? "bg-lime-500/60"
                    : "bg-lime-500 hover:bg-lime-400",
                  FOCUS_RING,
                  "interactive-scale",
                )}
              >
                {nearbyLoading ? (
                  <RotateCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Navigation className="h-4 w-4" />
                )}
              </button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Select
                value={serviceType || "all"}
                onValueChange={(value) => setServiceType(value === "all" ? "" : value)}
              >
                <SelectTrigger
                  className={cn("glass-input h-10 text-white", FOCUS_RING)}
                  aria-label={t("shops.filterServiceAria")}
                >
                  <SelectValue placeholder={t("shops.allServices")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("shops.allServices")}</SelectItem>
                  <SelectItem value="Mechanical Repair">{t("shops.mechanicalRepair")}</SelectItem>
                  <SelectItem value="Auto Electric">{t("shops.autoElectric")}</SelectItem>
                  <SelectItem value="Spare Parts Shop">{t("shops.spareParts")}</SelectItem>
                  <SelectItem value="Towing/Roadside Assistance">{t("shops.towingRoadside")}</SelectItem>
                  <SelectItem value="Gas Station">{t("shops.gasStation")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={openNow} onValueChange={setOpenNow}>
                <SelectTrigger
                  className={cn("glass-input h-10 text-white", FOCUS_RING)}
                  aria-label={t("shops.filterAvailabilityAria")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("shops.anyAvailability")}</SelectItem>
                  <SelectItem value="open">{t("shops.openNow")}</SelectItem>
                  <SelectItem value="closed">{t("shops.closed")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="mt-2 text-xs text-slate-400" aria-live="polite">
              {!position
                ? t("screens.allowLocationDiscover")
                : nearbyLoading
                  ? t("screens.searchingNearby")
                  : t("screens.centersNearby", { count: centers.length })}
            </p>
          </div>
        </div>
      </div>

      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} forceDrawer={true} />
    </div>
  );
}
