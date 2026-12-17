import { useCallback, useRef, useState } from "react";
import { motion, useMotionValueEvent, useReducedMotion, useScroll, useTransform } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import {
  Activity,
  ArrowRight,
  Battery,
  ChevronDown,
  KeyRound,
  ShieldCheck,
  Truck,
  Sun,
  Moon,
} from "lucide-react";
import { useLanguage } from "../context/language-context-instance";
import { LanguageSwitcher } from "../components/language-switcher";
import { Button } from "../components/ui/button";
import { Badge } from "../components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { InteractiveCarShowcase, type HotspotId } from "../components/landing/InteractiveCarShowcase";

type ServiceId = "diagnostics" | "towing" | "lockout" | "roadside";

const SERVICES: ReadonlyArray<{
  id: ServiceId;
  icon: typeof Battery;
  nameKey: string;
  descKey: string;
  hotspot: HotspotId;
}> = [
  { id: "diagnostics", icon: Battery, nameKey: "landing.services.diagnostics.name", descKey: "landing.services.diagnostics.desc", hotspot: "engine" },
  { id: "towing", icon: Truck, nameKey: "landing.services.towing.name", descKey: "landing.services.towing.desc", hotspot: "tires" },
  { id: "lockout", icon: KeyRound, nameKey: "landing.services.lockout.name", descKey: "landing.services.lockout.desc", hotspot: "cabin" },
  { id: "roadside", icon: ShieldCheck, nameKey: "landing.services.roadside.name", descKey: "landing.services.roadside.desc", hotspot: "body" },
];

const HOTSPOT_TO_SERVICE: Record<HotspotId, ServiceId> = {
  engine: "diagnostics",
  tires: "towing",
  cabin: "lockout",
  body: "roadside",
};

const FEATURES: ReadonlyArray<{
  titleKey: string;
  descKey: string;
  icon: typeof ShieldCheck;
  delay: number;
}> = [
  { titleKey: "landing.feature.technicianTitle", descKey: "landing.feature.technicianDesc", icon: ShieldCheck, delay: 0 },
  { titleKey: "landing.feature.dispatchTitle", descKey: "landing.feature.dispatchDesc", icon: Activity, delay: 120 },
  { titleKey: "landing.feature.partsTitle", descKey: "landing.feature.partsDesc", icon: Battery, delay: 240 },
];

export function LandingPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const reduced = useReducedMotion();

  const [selected, setSelected] = useState<ServiceId | null>(null);
  const [activeCard, setActiveCard] = useState<ServiceId | null>(null);
  const sectionRef = useRef<HTMLDivElement | null>(null);

  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ["start end", "end start"],
  });

  const [explode, setExplode] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (value) => {
    if (!reduced) setExplode(Math.min(1, Math.max(0, value)));
  });

  const cardOneY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -70]);
  const cardTwoY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -130]);
  const cardThreeY = useTransform(scrollYProgress, [0, 1], [0, reduced ? 0 : -40]);
  const stageScale = useTransform(scrollYProgress, [0, 1], [0.96, 1]);

  const openService = useCallback((id: ServiceId) => setSelected(id), []);
  const handleHotspot = useCallback((id: HotspotId) => {
    const service = HOTSPOT_TO_SERVICE[id];
    setActiveCard(service);
    setSelected(service);
  }, []);

  const selectedService = selected ? SERVICES.find((s) => s.id === selected) : null;

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#07080d] text-foreground">
      {/* Ambient studio background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 start-1/4 h-[28rem] w-[28rem] rounded-full bg-orange-500/15 blur-3xl" />
        <div className="absolute top-1/3 -end-32 h-[24rem] w-[24rem] rounded-full bg-amber-400/10 blur-3xl" />
        <div className="absolute bottom-0 start-0 h-[20rem] w-[20rem] rounded-full bg-blue-600/10 blur-3xl" />
      </div>

      {/* Header */}
      <header className="relative z-20 mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-4 md:px-8">
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/logo.png" alt={t("landing.brand")} className="h-10 w-10 rounded-xl object-cover" />
          <span className="text-xl font-black tracking-wider">SYNLY</span>
        </Link>
        <div className="flex items-center gap-2">
          <nav aria-label="main" className="hidden items-center gap-1 md:flex">
            {SERVICES.map((service) => (
              <button
                key={service.id}
                type="button"
                onClick={() => openService(service.id)}
                className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              >
                {t(service.nameKey)}
              </button>
            ))}
          </nav>
          <LanguageSwitcher />
          <button
            type="button"
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? t("landing.a11y.themeLight") : t("landing.a11y.themeDark")}
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Hero */}
      <section className="relative z-10 mx-auto grid w-full max-w-7xl items-center gap-8 px-4 pb-16 pt-8 md:grid-cols-2 md:px-8 md:pb-24 md:pt-16">
        <div className="max-w-xl">
          <Badge variant="outline" className="mb-5 gap-2 border-orange-400/30 bg-orange-400/10 px-3 py-1 text-xs font-semibold text-orange-300">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-orange-400 opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-orange-400" />
            </span>
            {t("landing.hero.badge")}
          </Badge>
          <h1 className="text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl xl:text-6xl">
            {t("landing.hero.title")}{" "}
            <span className="bg-gradient-to-r from-orange-400 via-amber-300 to-yellow-400 bg-clip-text text-transparent">
              {t("landing.hero.titleHighlight")}
            </span>
          </h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted-foreground md:text-lg">
            {t("landing.hero.subtitle")}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => navigate("/register")} size="lg" className="bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25 hover:from-orange-600 hover:to-amber-600">
              {t("landing.hero.ctaPrimary")}
              <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
            </Button>
            <Button onClick={() => navigate("/login")} size="lg" variant="outline" className="border-white/15 bg-white/5 text-foreground hover:bg-white/10">
              {t("landing.hero.ctaSecondary")}
            </Button>
          </div>
          <div className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
            <ChevronDown className="h-4 w-4 animate-bounce motion-reduce:animate-none" />
            {t("landing.hero.scrollHint")}
          </div>
        </div>

        <InteractiveCarShowcase
          showControls
          onHotspot={handleHotspot}
          className="w-full"
        />
      </section>

      {/* Quick service connectors */}
      <section aria-labelledby="services-heading" className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-16 md:px-8">
        <div className="mb-6 text-center">
          <h2 id="services-heading" className="text-2xl font-bold tracking-tight md:text-3xl">{t("landing.services.title")}</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">{t("landing.services.subtitle")}</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map((service) => {
            const Icon = service.icon;
            const active = activeCard === service.id;
            return (
              <button
                key={service.id}
                type="button"
                onClick={() => openService(service.id)}
                aria-pressed={active}
                className={[
                  "group relative overflow-hidden rounded-2xl border p-5 text-start transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400",
                  active
                    ? "border-orange-400/60 bg-orange-400/10 shadow-lg shadow-orange-500/10"
                    : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]",
                ].join(" ")}
              >
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-orange-300">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-semibold">{t(service.nameKey)}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{t(service.descKey)}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-orange-300 opacity-0 transition-opacity group-hover:opacity-100">
                  {t("landing.services.request")}
                  <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Exploded feature section (scroll-driven) */}
      <section ref={sectionRef} aria-labelledby="exploded-heading" className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-24 md:px-8">
        <div className="mb-10 text-center">
          <h2 id="exploded-heading" className="text-2xl font-bold tracking-tight md:text-3xl">{t("landing.exploded.title")}</h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-muted-foreground">{t("landing.exploded.subtitle")}</p>
        </div>

        <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
          <motion.div style={{ scale: stageScale }} className="flex justify-center">
            <InteractiveCarShowcase explodeAmount={explode} showControls={false} compact />
          </motion.div>

          <div className="grid gap-4">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              const y = index === 0 ? cardOneY : index === 1 ? cardTwoY : cardThreeY;
              return (
                <motion.div
                  key={feature.titleKey}
                  style={{ y }}
                  initial={reduced ? false : { opacity: 0, y: 24 }}
                  whileInView={reduced ? undefined : { opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-80px" }}
                  transition={{ delay: reduced ? 0 : feature.delay / 1000, duration: 0.6, ease: "easeOut" }}
                  className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
                >
                  <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg border border-orange-400/30 bg-orange-400/10 text-orange-300">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h3 className="font-semibold">{t(feature.titleKey)}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{t(feature.descKey)}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Sticky bottom action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-black/70 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between md:px-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:animate-none" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
              </span>
              {t("landing.sticky.statusOnline")}
            </span>
            <span className="flex items-center gap-1.5"><Activity className="h-3.5 w-3.5 text-orange-400" />{t("landing.sticky.statusDispatch")}</span>
            <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-orange-400" />{t("landing.sticky.live")}</span>
            <span className="text-muted-foreground/80">{t("landing.sticky.counter", { count: 24 })}</span>
          </div>
          <Button onClick={() => navigate("/register")} className="bg-gradient-to-r from-orange-500 to-amber-500 text-white hover:from-orange-600 hover:to-amber-600">
            {t("landing.sticky.cta")}
            <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
          </Button>
        </div>
      </div>

      {/* Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-28 pt-8 text-center text-xs text-muted-foreground md:px-8">
        <nav aria-label="legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link to="/privacy" className="transition hover:text-foreground">{t("legal.nav.privacy")}</Link>
          <Link to="/terms" className="transition hover:text-foreground">{t("legal.nav.terms")}</Link>
          <Link to="/support" className="transition hover:text-foreground">{t("legal.nav.support")}</Link>
        </nav>
        <p className="mt-4">© {new Date().getFullYear()} {t("landing.brand")}.</p>
      </footer>

      {/* Service detail dialog */}
      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedService ? t(selectedService.nameKey) : ""}</DialogTitle>
            <DialogDescription>{selectedService ? t(selectedService.descKey) : ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>{t("common.cancel")}</Button>
            <Button onClick={() => { setSelected(null); navigate("/register"); }} className="bg-gradient-to-r from-orange-500 to-amber-500 text-white hover:from-orange-600 hover:to-amber-600">
              {t("landing.services.request")}
              <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default LandingPage;