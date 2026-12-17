import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLanguage } from "../../context/language-context-instance";
import { Armchair, Battery, CircleDashed, Gauge, Lightbulb, Radio, ShieldAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type ShowcaseMode = "overview" | "diagnostics" | "suspension" | "spareParts" | "emergency";
export type CarPreset = "slylyAmber" | "neonAmber" | "stealthSlate";
export type HotspotId = "engine" | "tires" | "cabin" | "body";

interface InteractiveCarShowcaseProps {
  /** 0..1 explosion amount driven by page scroll (0 = intact vehicle). */
  explodeAmount?: number;
  /** Called when a car hotspot is clicked. */
  onHotspot?: (id: HotspotId) => void;
  /** Show mode tabs + presets + hints (false for scroll-driven exploded stage). */
  showControls?: boolean;
  /** Compact stage sizing for the lower exploded section. */
  compact?: boolean;
  className?: string;
}

const MODE_ORDER: ShowcaseMode[] = ["overview", "diagnostics", "suspension", "spareParts", "emergency"];

const PRESET_VALUES: Record<CarPreset, { accent: string; accent2: string; rim: string; underglow: string; glow: string }> = {
  slylyAmber: { accent: "#F59E0B", accent2: "#D97706", rim: "#F59E0B", underglow: "#F59E0B", glow: "rgba(245,158,11,0.55)" },
  neonAmber: { accent: "#FDE047", accent2: "#F59E0B", rim: "#FDE047", underglow: "#F97316", glow: "rgba(253,224,71,0.7)" },
  stealthSlate: { accent: "#94A3B8", accent2: "#64748B", rim: "#CBD5E1", underglow: "#475569", glow: "rgba(148,163,184,0.35)" },
};

const HOTSPOTS: Array<{ id: HotspotId; icon: LucideIcon; left: number; top: number; label: string; service: string }> = [
  { id: "engine", icon: Battery, left: 52, top: 40, label: "landing.hotspot.engine", service: "landing.hotspot.engineService" },
  { id: "tires", icon: CircleDashed, left: 22, top: 66, label: "landing.hotspot.tires", service: "landing.hotspot.tiresService" },
  { id: "cabin", icon: Armchair, left: 66, top: 24, label: "landing.hotspot.cabin", service: "landing.hotspot.cabinService" },
  { id: "body", icon: Lightbulb, left: 78, top: 52, label: "landing.hotspot.body", service: "landing.hotspot.bodyService" },
];

const ENGINE_PARTS: Array<{ key: string; label: string; left: number; top: number; z: number }> = [
  { key: "landing.engine.block", label: "landing.engine.block", left: 46, top: 46, z: 120 },
  { key: "landing.engine.batteryModule", label: "landing.engine.batteryModule", left: 30, top: 56, z: 160 },
  { key: "landing.engine.sensorNodes", label: "landing.engine.sensorNodes", left: 62, top: 52, z: 140 },
];

const SUSPENSION_PARTS: Array<{ key: string; label: string; left: number; top: number; z: number }> = [
  { key: "landing.suspension.coils", label: "landing.suspension.coils", left: 34, top: 60, z: 150 },
  { key: "landing.suspension.brakes", label: "landing.suspension.brakes", left: 60, top: 62, z: 170 },
  { key: "landing.suspension.anchors", label: "landing.suspension.anchors", left: 74, top: 56, z: 130 },
];

const SPARE_PARTS: Array<{ key: string; label: string; left: number; top: number; z: number }> = [
  { key: "landing.part.brakes", label: "landing.part.brakes", left: 28, top: 40, z: 160 },
  { key: "landing.part.battery", label: "landing.part.battery", left: 44, top: 30, z: 190 },
  { key: "landing.part.filters", label: "landing.part.filters", left: 60, top: 38, z: 150 },
  { key: "landing.part.tires", label: "landing.part.tires", left: 72, top: 58, z: 170 },
  { key: "landing.part.belts", label: "landing.part.belts", left: 50, top: 66, z: 140 },
];

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function InteractiveCarShowcase({
  explodeAmount = 0,
  onHotspot,
  showControls = true,
  compact = false,
  className,
}: InteractiveCarShowcaseProps) {
  const { t } = useLanguage();
  const reduced = usePrefersReducedMotion();

  const [mode, setMode] = useState<ShowcaseMode>("overview");
  const [preset, setPreset] = useState<CarPreset>("slylyAmber");
  const [activeHotspot, setActiveHotspot] = useState<HotspotId | null>(null);
  const [rotation, setRotation] = useState({ x: -12, y: 24 });
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const dragOffset = useRef({ x: 0, y: 0 });
  const scrollTilt = useRef({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);

  const palette = PRESET_VALUES[preset];

  // Scroll-linked tilt (passive, rAF-throttled). Disabled for reduced motion.
  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const el = stageRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const viewport = window.innerHeight || 1;
        const progress = Math.min(1, Math.max(0, (rect.top + rect.height / 2 - viewport / 2) / viewport));
        scrollTilt.current.x = -18 + progress * 36;
        scrollTilt.current.y = 24 + progress * -48;
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [reduced]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    (event.target as Element).setPointerCapture?.(event.pointerId);
    dragOffset.current = { x: event.clientX - rotation.y, y: event.clientY - rotation.x };
    setDrag({ x: event.clientX, y: event.clientY });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag || reduced) return;
    const rx = event.clientY - dragOffset.current.y;
    const ry = event.clientX - dragOffset.current.x;
    setRotation({ x: rx, y: ry });
  };

  const endDrag = () => setDrag(null);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = 6;
    if (event.key === "ArrowLeft") { setRotation((r) => ({ ...r, y: r.y + step })); event.preventDefault(); }
    else if (event.key === "ArrowRight") { setRotation((r) => ({ ...r, y: r.y - step })); event.preventDefault(); }
    else if (event.key === "ArrowUp") { setRotation((r) => ({ ...r, x: r.x + step })); event.preventDefault(); }
    else if (event.key === "ArrowDown") { setRotation((r) => ({ ...r, x: r.x - step })); event.preventDefault(); }
  };

  const selectHotspot = useCallback(
    (id: HotspotId) => {
      setActiveHotspot(id);
      onHotspot?.(id);
      setMode((current) => {
        if (id === "engine") return "diagnostics";
        if (id === "tires") return "suspension";
        if (id === "cabin") return "spareParts";
        return current;
      });
    },
    [onHotspot]
  );

  const exploded = explodeAmount > 0.01 || mode !== "overview";
  const showDiagnostics = mode === "diagnostics" || explodeAmount > 0.35;
  const showSuspension = mode === "suspension" || explodeAmount > 0.5;
  const showSpareParts = mode === "spareParts" || explodeAmount > 0.7;
  const showEmergency = mode === "emergency";

  const detailParts = useMemo(() => {
    if (showSpareParts) return SPARE_PARTS;
    if (showSuspension) return SUSPENSION_PARTS;
    if (showDiagnostics) return ENGINE_PARTS;
    return [];
  }, [showDiagnostics, showSuspension, showSpareParts]);

  const detailZ = (baseZ: number) => baseZ + explodeAmount * 120;

  const statusLabel = showEmergency
    ? t("landing.emergency.active")
    : mode === "diagnostics"
      ? t("landing.hud.compatibility")
      : mode === "suspension"
        ? t("landing.mode.suspension")
        : mode === "spareParts"
          ? t("landing.chassis.label")
          : t("landing.hud.live");

  const actionKey = activeHotspot
    ? HOTSPOTS.find((h) => h.id === activeHotspot)?.service
    : undefined;

  const stageTransform = `rotateX(${rotation.x + scrollTilt.current.x}deg) rotateY(${rotation.y + scrollTilt.current.y}deg) translateZ(${compact ? 0 : 20}px)`;

  return (
    <div
      ref={stageRef}
      role="group"
      aria-roledescription="interactive 3D vehicle showcase"
      aria-label={t("landing.hero.badge")}
      className={[
        "relative select-none overflow-hidden rounded-3xl border border-white/10 bg-[radial-gradient(circle_at_50%_30%,#151821_0%,#0a0b10_70%)] shadow-2xl shadow-black/60",
        compact ? "mx-auto w-full max-w-2xl" : "w-full",
        className ?? "",
      ].join(" ")}
      style={{
        perspective: "1200px",
        minHeight: compact ? 280 : 380,
        "--accent": palette.accent,
        "--accent-2": palette.accent2,
        "--rim": palette.rim,
        "--underglow": palette.underglow,
        "--glow": palette.glow,
      } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      tabIndex={0}
    >
      {/* Blueprint grid backdrop */}
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full opacity-[0.16]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="landing-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="var(--accent)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#landing-grid)" />
      </svg>

      {/* Underglow */}
      <div
        aria-hidden="true"
        className="absolute left-1/2 bottom-[18%] h-40 w-[78%] -translate-x-1/2 rounded-full blur-3xl opacity-70"
        style={{ background: "var(--underglow)", animation: reduced ? "none" : "landing-pulse 4s ease-in-out infinite" }}
      />

      {/* 3D vehicle stage */}
      <div
        className="absolute inset-0 flex items-center justify-center [transform-style:preserve-3d]"
        style={{ transform: stageTransform, transition: reduced ? "none" : "transform 0.25s ease-out" }}
      >
        <div className="relative [transform-style:preserve-3d] motion-safe:animate-[landing-float_6s_ease-in-out_infinite]" style={{ animationPlayState: reduced ? "paused" : "running" }}>
          {/* SVG body silhouette */}
          <svg
            viewBox="0 0 420 180"
            className={compact ? "h-40 w-auto drop-shadow-2xl" : "h-52 w-auto drop-shadow-2xl"}
            style={{ filter: "drop-shadow(0 30px 60px rgba(0,0,0,0.6))" }}
            aria-hidden="true"
          >
            <g>
              {/* body shell */}
              <path
                d="M40 120 Q40 92 74 88 L150 78 Q210 66 286 78 L340 92 Q382 100 386 124 Q388 140 366 142 L86 142 Q52 140 40 120 Z"
                fill="#1b1f27"
                stroke="var(--rim)"
                strokeWidth="1.5"
                opacity="0.98"
              />
              {/* cabin */}
              <path
                d="M168 84 L214 60 Q224 56 238 60 L286 82 Q240 92 168 84 Z"
                fill="#232833"
                stroke="var(--rim)"
                strokeWidth="1"
                opacity="0.95"
              />
              {/* windows */}
              <path d="M176 82 L216 62 Q226 58 236 62 L278 82 Q226 90 176 82 Z" fill="#0b0d12" opacity="0.9" />
              {/* wheels */}
              <g>
                <circle cx="104" cy="128" r="26" fill="#0b0d12" stroke="var(--rim)" strokeWidth="2" />
                <circle cx="104" cy="128" r="12" fill="var(--accent)" opacity="0.85" />
                <circle cx="330" cy="128" r="26" fill="#0b0d12" stroke="var(--rim)" strokeWidth="2" />
                <circle cx="330" cy="128" r="12" fill="var(--accent)" opacity="0.85" />
              </g>
              {/* headlights */}
              <rect x="356" y="108" width="16" height="10" rx="5" fill="var(--accent)" opacity="0.95" />
              <rect x="356" y="120" width="16" height="6" rx="3" fill="var(--accent)" opacity="0.6" />
              {/* taillights */}
              <rect x="52" y="112" width="10" height="10" rx="4" fill="var(--accent-2)" opacity="0.9" />
              {/* amber accent stripe */}
              <path d="M120 132 Q240 140 360 128" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.7" />
            </g>
          </svg>

          {/* Exploded detail layers (3D) */}
          {detailParts.length > 0 && (
            <div
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 [transform-style:preserve-3d]"
              style={{
                transform: `translate3d(-50%,-50%,0) rotateX(-8deg) rotateY(${exploded ? 18 : 0}deg)`,
              }}
            >
              {detailParts.map((part) => (
                <div
                  key={part.key}
                  className="absolute flex flex-col items-center gap-1 whitespace-nowrap"
                  style={{
                    left: `${part.left}%`,
                    top: `${part.top}%`,
                    transform: `translate3d(0,0,${detailZ(part.z)}px) rotateY(${exploded ? 24 : 0}deg)`,
                    transition: reduced ? "none" : "transform 600ms cubic-bezier(0.22,1,0.36,1)",
                  }}
                >
                  <div
                    className="h-16 w-16 rounded-xl border border-[var(--rim)] bg-gradient-to-br from-white/15 to-black/40 backdrop-blur-sm"
                    style={{ boxShadow: `0 0 30px var(--glow)` }}
                  />
                  <span className="text-[10px] font-medium text-foreground/90 drop-shadow">{t(part.label)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Spare-parts floating chassis label */}
          {showSpareParts && (
            <div className="absolute start-1/2 top-2 -translate-x-1/2 text-[10px] font-semibold uppercase tracking-widest text-[var(--accent)]">
              {t("landing.chassis.label")}
            </div>
          )}

          {/* Hotspots */}
          {HOTSPOTS.map((hotspot) => {
            const Icon = hotspot.icon;
            const active = activeHotspot === hotspot.id;
            return (
              <button
                key={hotspot.id}
                type="button"
                onClick={() => selectHotspot(hotspot.id)}
                aria-label={t(hotspot.label)}
                aria-pressed={active}
                className="absolute z-20 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--rim)]/60 bg-black/50 text-[var(--accent)] backdrop-blur-sm transition-all hover:scale-110 hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                style={{ left: `${hotspot.left}%`, top: `${hotspot.top}%` }}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>

      {/* HUD telemetry overlay */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-white/10 bg-black/45 p-2 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur-md">
          <span className="flex items-center gap-1"><Gauge className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.speed")}: 0 km/h</span>
          <span className="flex items-center gap-1"><ShieldAlert className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.status")}: {statusLabel}</span>
          <span className="flex items-center gap-1"><Radio className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.compatibility")}: {t("landing.hud.available")}</span>
          <span className="flex items-center gap-1"><span className="relative flex h-1.5 w-1.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-75 motion-reduce:animate-none" /><span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /></span>{t("landing.hud.live")}</span>
        </div>
        <div className="pointer-events-auto flex flex-col items-end gap-1">
          {activeHotspot && actionKey && (
            <button
              type="button"
              onClick={() => onHotspot?.(activeHotspot)}
              className="pointer-events-auto rounded-lg border border-[var(--rim)]/60 bg-black/60 px-2.5 py-1.5 text-[10px] font-semibold text-[var(--accent)] backdrop-blur-md transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {t(actionKey)}
            </button>
          )}
          <span className="rounded-lg bg-black/45 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur-md">
            {t("landing.showcase.drag")}
          </span>
        </div>
      </div>

      {/* Emergency status banner */}
      {showEmergency && (
        <div className="absolute inset-x-3 top-1/3 rounded-2xl border border-[var(--rim)]/60 bg-black/65 p-3 text-center backdrop-blur-md">
          <p className="text-sm font-bold text-[var(--accent)]">{t("landing.emergency.active")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{t("landing.emergency.nearby")}</p>
          <p className="text-xs text-muted-foreground">{t("landing.emergency.eta")}</p>
        </div>
      )}

      {/* Controls */}
      {showControls && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col gap-2 p-3">
          <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label={t("landing.presets.label")}>
            {MODE_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={[
                  "rounded-full border px-2.5 py-1 text-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                  mode === m
                    ? "border-[var(--rim)] bg-[var(--accent)]/20 text-foreground"
                    : "border-white/10 bg-white/5 text-muted-foreground hover:text-foreground",
                ].join(" ")}
              >
                {t(`landing.mode.${m === "spareParts" ? "spareParts" : m}`)}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label={t("landing.presets.label")}>
            {(Object.keys(PRESET_VALUES) as CarPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                aria-pressed={preset === p}
                className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                {t(`landing.preset.${p}`)}
              </button>
            ))}
          </div>
          <div className="text-center text-[10px] text-muted-foreground">
            {explodeAmount > 0.01 ? t("landing.showcase.explodedHint") : t("landing.showcase.hint")}
          </div>
        </div>
      )}

      <style>{`
        @keyframes landing-pulse { 0%,100% { opacity: 0.45; transform: scale(1); } 50% { opacity: 0.85; transform: scale(1.06); } }
        @keyframes landing-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
        @media (prefers-reduced-motion: reduce) {
          .landing-anim { animation: none !important; }
        }
      `}</style>
    </div>
  );
}

export default InteractiveCarShowcase;
