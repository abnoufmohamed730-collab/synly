import { memo, useCallback, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useSpring, useMotionValueEvent } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { ArrowRight, Battery, ChevronDown, KeyRound, ShieldCheck, Sun, Moon, Truck } from "lucide-react";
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
type ChapterId = 0 | 1 | 2 | 3 | 4;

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
  battery: "diagnostics",
  fuel: "diagnostics",
  tires: "towing",
  cabin: "lockout",
  body: "roadside",
  brakes: "roadside",
};

// Scroll-fraction each quick chapter button targets (0..1 across the track).
const CHAPTER_TARGETS: ReadonlyArray<{ chapter: 1 | 2 | 3; fraction: number }> = [
  { chapter: 1, fraction: 0.28 },
  { chapter: 2, fraction: 0.51 },
  { chapter: 3, fraction: 0.73 },
];

const CHAPTER_ROUTE: Readonly<Record<1 | 2 | 3, string>> = {
  1: "/user/shops",
  2: "/user/requests",
  3: "/user/catalog",
};

const chapterForProgress = (p: number): ChapterId => (p < 0.16 ? 0 : p < 0.4 ? 1 : p < 0.62 ? 2 : p < 0.84 ? 3 : 4);

const MemoShowcase = memo(InteractiveCarShowcase);

export function LandingPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const reduced = useReducedMotion();

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [selected, setSelected] = useState<ServiceId | null>(null);
  const [activeChapter, setActiveChapter] = useState<ChapterId>(0);
  const [pct, setPct] = useState(0);

  const { scrollYProgress } = useScroll({ target: trackRef, offset: ["start start", "end end"] });
  const smooth = useSpring(scrollYProgress, reduced ? { stiffness: 1000, damping: 50 } : { stiffness: 90, damping: 20, mass: 0.9 });

  useMotionValueEvent(smooth, "change", (value) => {
    const next = chapterForProgress(value);
    setActiveChapter((prev) => (prev === next ? prev : next));
    const rounded = Math.round(value * 100);
    setPct((prev) => (prev === rounded ? prev : rounded));
  });

  const openService = useCallback((id: ServiceId) => setSelected(id), []);
  const handleHotspot = useCallback((id: HotspotId) => {
    setSelected(HOTSPOT_TO_SERVICE[id]);
  }, []);

  const scrollToChapter = useCallback(
    (fraction: number) => {
      const el = trackRef.current;
      if (!el) return;
      const max = el.offsetHeight - window.innerHeight;
      window.scrollTo({ top: Math.max(0, fraction * max), behavior: reduced ? "auto" : "smooth" });
    },
    [reduced],
  );

  const selectedService = selected ? SERVICES.find((s) => s.id === selected) : null;
  const chapterKey = activeChapter === 1 ? "certified" : activeChapter === 2 ? "emergency" : activeChapter === 3 ? "parts" : "";

  return (
    <div className="relative min-h-screen bg-[#F6F8F4] text-[#0B0D10] dark:bg-[#07080D] dark:text-[#F8FAFC]">
      {/* Ambient studio background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-32 start-1/4 h-[28rem] w-[28rem] rounded-full bg-lime-400/15 blur-3xl dark:bg-lime-400/20" />
        <div className="absolute top-1/3 -end-32 h-[24rem] w-[24rem] rounded-full bg-lime-300/10 blur-3xl dark:bg-lime-300/15" />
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
                className="rounded-full px-3 py-1.5 text-xs font-medium text-[#3F4752] dark:text-slate-300 transition-colors hover:bg-black/5 dark:hover:bg-white/5 hover:text-[#0B0D10] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 dark:focus-visible:ring-lime-400"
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
            className="rounded-xl border border-[#0B0D10]/10 dark:border-white/10 bg-white/80 dark:bg-white/5 p-2 text-[#3F4752] dark:text-slate-300 transition-colors hover:bg-black/5 dark:hover:bg-white/10 hover:text-[#0B0D10] dark:hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 dark:focus-visible:ring-lime-400"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <Button onClick={() => navigate("/login")} variant="outline" size="sm">
            {t("landing.hero.signIn")}
          </Button>
        </div>
      </header>

      {/* Scroll-driven stage */}
      <div ref={trackRef} className="relative" style={{ height: "500vh" }}>
        <div className="sticky top-0 flex h-dvh items-center overflow-hidden">
          {/* Car — right on desktop, top on mobile */}
          <div className="absolute inset-y-0 inset-x-0 hidden items-center justify-center lg:flex">
            <div className="flex h-full w-[74%] max-w-[940px] items-center justify-center">
              <MemoShowcase
                explodeAmount={smooth}
                onHotspot={handleHotspot}
                showControls={false}
                className="pointer-events-auto w-full"
              />
            </div>
          </div>
          <div className="absolute inset-x-0 top-[14%] flex justify-center lg:hidden">
            <div className="w-[150vw] max-w-none">
              <MemoShowcase
                explodeAmount={smooth}
                onHotspot={handleHotspot}
                showControls={false}
                className="pointer-events-auto w-full"
              />
            </div>
          </div>

          {/* Chapter panel — left on desktop, bottom on mobile */}
          <div className="absolute inset-x-[5vw] bottom-[104px] z-10 lg:inset-y-0 lg:inset-x-auto lg:left-[4vw] lg:bottom-auto lg:w-[min(460px,44vw)]">
            <div className="flex items-end lg:items-center">
              <motion.div
                key={activeChapter}
                initial={reduced ? false : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, ease: "easeOut" }}
                className="w-full pb-2 lg:pb-0"
              >
                {activeChapter === 0 ? (
                  <>
                    <Badge variant="outline" className="mb-5 gap-2 border-[#D8F338]/60 bg-[#D8F338] px-3 py-1 text-xs font-bold text-[#090A0B]">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#090A0B] opacity-40 motion-reduce:animate-none" />
                        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[#090A0B]" />
                      </span>
                      {t("landing.hero.badge")}
                    </Badge>
                    <h1 className="text-3xl font-black leading-[1.08] tracking-tight sm:text-4xl xl:text-5xl">
                      {t("landing.hero.title")}{" "}
                      <span className="bg-gradient-to-r from-lime-600 via-lime-500 to-emerald-600 bg-clip-text text-transparent dark:from-lime-300 dark:via-lime-200 dark:to-emerald-200">
                        {t("landing.hero.titleHighlight")}
                      </span>
                    </h1>
                    <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground md:text-base">
                      {t("landing.hero.subtitle")}
                    </p>
                    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                      <Button
                        onClick={() => navigate("/register")}
                        className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] text-[#090A0B] shadow-lg shadow-lime-500/25 hover:from-[#E2FF5A] hover:to-[#D6F24A]"
                      >
                        {t("landing.hero.getStarted")}
                        <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                      </Button>
                      <Button onClick={() => navigate("/login")} variant="outline" className="border-[#0B0D10]/15 dark:border-white/15 bg-white/80 dark:bg-white/5 text-[#0B0D10] dark:text-foreground hover:bg-black/5 dark:hover:bg-white/10">
                        {t("landing.hero.signIn")}
                      </Button>
                    </div>
                    <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
                      <ChevronDown className="h-4 w-4 animate-bounce motion-reduce:animate-none" />
                      {t("landing.hero.scrollHint")}
                    </div>
                  </>
                ) : activeChapter === 4 ? (
                  <>
                    <h2 className="text-3xl font-black leading-tight tracking-tight sm:text-4xl">{t("landing.chapter.role.title")}</h2>
                    <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground md:text-base">
                      {t("landing.chapter.role.desc")}
                    </p>
                    <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                      <Button
                        onClick={() => navigate("/register")}
                        className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] text-[#090A0B] hover:from-[#E2FF5A] hover:to-[#D6F24A]"
                      >
                        {t("landing.cta.driver")}
                        <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                      </Button>
                      <Button
                        onClick={() => navigate("/register")}
                        variant="outline"
                        className="border-[#0B0D10]/15 dark:border-white/15 bg-white/80 dark:bg-white/5 text-[#0B0D10] dark:text-foreground hover:bg-black/5 dark:hover:bg-white/10"
                      >
                        {t("landing.cta.center")}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-lime-700 dark:text-lime-300">
                      {t(`landing.chapter.${chapterKey}.kicker`)}
                    </p>
                    <h2 className="text-3xl font-black leading-tight tracking-tight sm:text-4xl">
                      {t(`landing.chapter.${chapterKey}.title`)}
                    </h2>
                    <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground md:text-base">
                      {t(`landing.chapter.${chapterKey}.desc`)}
                    </p>
                    <Button
                      onClick={() => navigate(CHAPTER_ROUTE[activeChapter as 1 | 2 | 3])}
                      variant="outline"
                      className="mt-5 border-[#0B0D10]/15 dark:border-white/15 bg-white/80 dark:bg-white/5 text-[#0B0D10] dark:text-foreground hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      {t(`landing.chapter.${chapterKey}.cta`)}
                      <ArrowRight className="ms-2 h-4 w-4 rtl:rotate-180" />
                    </Button>
                  </>
                )}
              </motion.div>
            </div>
          </div>

          {/* Dock: scroll progress + quick chapter buttons */}
          <div className="absolute inset-x-[5vw] bottom-[calc(18px+env(safe-area-inset-bottom,0px))] z-20 flex flex-wrap items-center gap-x-4 gap-y-2">
            <span dir="ltr" className="hidden shrink-0 font-mono text-[11px] text-muted-foreground sm:inline">
              {t("landing.dock.scroll")} {String(pct).padStart(3, "0")}%
            </span>
            <div aria-hidden="true" className="hidden h-px flex-1 bg-[#0B0D10]/10 dark:bg-white/10 sm:block">
              <div className="h-full bg-gradient-to-r from-[#D8F338] to-[#C8EE2B]" style={{ width: `${pct}%` }} />
            </div>
            <div role="group" aria-label={t("landing.dock.scroll")} className="flex flex-wrap gap-1.5">
              {CHAPTER_TARGETS.map(({ chapter, fraction }) => {
                const active = activeChapter === chapter;
                return (
                  <button
                    key={chapter}
                    type="button"
                    onClick={() => scrollToChapter(fraction)}
                    aria-pressed={active}
                    className={[
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-500 dark:focus-visible:ring-lime-400",
                      active
                        ? "border-[#D8F338] bg-[#D8F338] text-[#090A0B]"
                        : "border-[#0B0D10]/10 dark:border-white/10 bg-white/80 dark:bg-white/5 text-[#3F4752] dark:text-muted-foreground hover:text-[#0B0D10] dark:hover:text-white",
                    ].join(" ")}
                  >
                    {t(chapter === 1 ? "landing.dock.centers" : chapter === 2 ? "landing.dock.emergency" : "landing.dock.parts")}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-7xl px-4 pb-10 pt-8 text-center text-xs text-muted-foreground md:px-8">
        <nav aria-label="legal" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
          <Link to="/privacy" className="transition hover:text-foreground">{t("legal.nav.privacy")}</Link>
          <Link to="/terms" className="transition hover:text-foreground">{t("legal.nav.terms")}</Link>
          <Link to="/support" className="transition hover:text-foreground">{t("legal.nav.support")}</Link>
        </nav>
        <p className="mt-3">© {new Date().getFullYear()} {t("landing.brand")}.</p>
      </footer>

      {/* Service detail dialog (hotspot / header nav) */}
      <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{selectedService ? t(selectedService.nameKey) : ""}</DialogTitle>
            <DialogDescription>{selectedService ? t(selectedService.descKey) : ""}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)}>{t("common.cancel")}</Button>
            <Button
              onClick={() => { setSelected(null); navigate("/register"); }}
              className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] text-[#090A0B] hover:from-[#E2FF5A] hover:to-[#D6F24A]"
            >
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