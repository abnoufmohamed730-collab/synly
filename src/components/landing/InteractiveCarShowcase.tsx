import { useState, type CSSProperties } from "react";
import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useLanguage } from "../../context/language-context-instance";
import { Armchair, Battery, CircleDashed, Gauge, Lightbulb, Radio, ShieldAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type CarPreset = "slylyAmber" | "neonAmber" | "stealthSlate";
export type HotspotId = "engine" | "tires" | "cabin" | "body";

type ShowcaseSize = "sm" | "md" | "lg";

interface InteractiveCarShowcaseProps {
  /** Scroll-driven 0..1 progress; parts separate then re-assemble (sin curve). */
  explodeAmount: MotionValue<number>;
  onHotspot?: (id: HotspotId) => void;
  /** Show preset switcher + hints (false for the scroll-driven stage). */
  showControls?: boolean;
  size?: ShowcaseSize;
  className?: string;
}

const PRESETS: Record<CarPreset, { accent: string; accent2: string; rim: string; underglow: string; glow: string }> = {
  slylyAmber: { accent: "#F59E0B", accent2: "#D97706", rim: "#F59E0B", underglow: "#F59E0B", glow: "rgba(245,158,11,0.55)" },
  neonAmber: { accent: "#FDE047", accent2: "#F59E0B", rim: "#FDE047", underglow: "#F97316", glow: "rgba(253,224,71,0.7)" },
  stealthSlate: { accent: "#94A3B8", accent2: "#64748B", rim: "#CBD5E1", underglow: "#475569", glow: "rgba(148,163,184,0.35)" },
};

const SIZES: Record<ShowcaseSize, { svg: string; minHeight: number }> = {
  sm: { svg: "h-40", minHeight: 320 },
  md: { svg: "h-56", minHeight: 420 },
  lg: { svg: "h-72 md:h-80", minHeight: 560 },
};

const HOTSPOTS: Array<{ id: HotspotId; icon: LucideIcon; left: number; top: number; label: string; service: string }> = [
  { id: "engine", icon: Battery, left: 52, top: 38, label: "landing.hotspot.engine", service: "landing.hotspot.engineService" },
  { id: "tires", icon: CircleDashed, left: 24, top: 68, label: "landing.hotspot.tires", service: "landing.hotspot.tiresService" },
  { id: "cabin", icon: Armchair, left: 66, top: 26, label: "landing.hotspot.cabin", service: "landing.hotspot.cabinService" },
  { id: "body", icon: Lightbulb, left: 80, top: 54, label: "landing.hotspot.body", service: "landing.hotspot.bodyService" },
];

const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function InteractiveCarShowcase({
  explodeAmount,
  onHotspot,
  showControls = true,
  size = "md",
  className,
}: InteractiveCarShowcaseProps) {
  const { t } = useLanguage();
  const reduced = useReducedMotion();

  const [preset, setPreset] = useState<CarPreset>("slylyAmber");
  const [activeHotspot, setActiveHotspot] = useState<HotspotId | null>(null);

  const palette = PRESETS[preset];
  const { svg: svgClass, minHeight } = SIZES[size];

  // Separation curve: 0 at both ends, peaks mid-track (parts re-assemble by 100%).
  // Reduced-motion users get a static assembled vehicle rather than scroll-driven transforms.
  const sep = useTransform(explodeAmount, (v) => (reduced ? 0 : Math.sin(clamp(v) * Math.PI)));

  // Camera framing (zoom + slight rotate) via an HTML wrapper (reliable transform-origin).
  const camTransform = useTransform(sep, (s) => `scale(${(1 + s * 0.06).toFixed(4)}) rotate(${(s * 3).toFixed(2)}deg)`);

  // Radar visibility in the emergency band of the track.
  const radarOpacity = useTransform(explodeAmount, (v) => (reduced ? 0 : v > 0.26 && v < 0.74 ? 1 : 0));

  // Per-part separation transforms (prototype-style offsets), all top-level hooks.
  const hoodT = useTransform(sep, (s) => `translate(0,${(-70 * s).toFixed(2)}px) rotate(${(-10 * s).toFixed(2)}deg)`);
  const cabT = useTransform(sep, (s) => `translate(0,${(-42 * s).toFixed(2)}px)`);
  const bodyT = useTransform(sep, (s) => `translate(0,${(8 * s).toFixed(2)}px)`);
  const engT = useTransform(sep, (s) => `translate(0,${(-80 * s).toFixed(2)}px)`);
  const batT = useTransform(sep, (s) => `translate(0,${(-120 * s).toFixed(2)}px)`);
  const wheelLT = useTransform(sep, (s) => `translate(${(-80 * s).toFixed(2)}px,${(18 * s).toFixed(2)}px)`);
  const wheelRT = useTransform(sep, (s) => `translate(${(80 * s).toFixed(2)}px,${(18 * s).toFixed(2)}px)`);

  const selectHotspot = (id: HotspotId) => {
    setActiveHotspot(id);
    onHotspot?.(id);
  };

  const statusLabel = activeHotspot
    ? t(HOTSPOTS.find((h) => h.id === activeHotspot)?.service ?? "landing.hud.live")
    : t("landing.hud.live");

  return (
    <div
      role="group"
      aria-roledescription="interactive 3D vehicle showcase"
      aria-label={`${t("landing.hero.badge")} — ${t("landing.hotspot.engine")}, ${t("landing.hotspot.tires")}, ${t("landing.hotspot.cabin")}, ${t("landing.hotspot.body")}`}
      className={[
        "relative select-none overflow-hidden rounded-3xl border border-white/10 bg-[radial-gradient(circle_at_50%_30%,#151821_0%,#0a0b10_70%)] shadow-2xl shadow-black/60",
        className ?? "",
      ].join(" ")}
      style={
        {
          perspective: "1200px",
          minHeight,
          "--accent": palette.accent,
          "--accent-2": palette.accent2,
          "--rim": palette.rim,
          "--underglow": palette.underglow,
          "--glow": palette.glow,
        } as CSSProperties
      }
    >
      {/* Blueprint grid backdrop */}
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full opacity-[0.14]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern id="lc-grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="var(--accent)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#lc-grid)" />
      </svg>

      {/* Underglow */}
      <div
        aria-hidden="true"
        className="absolute bottom-[16%] left-1/2 h-44 w-[80%] -translate-x-1/2 rounded-full blur-3xl opacity-70"
        style={{ background: "var(--underglow)", animation: reduced ? "none" : "lc-pulse 4s ease-in-out infinite" }}
      />

      {/* 3D vehicle (camera-framed) */}
      <motion.div
        style={{ transform: camTransform, transformOrigin: "50% 50%" }}
        className="absolute inset-0 flex items-center justify-center"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 800 400"
          className={`${svgClass} w-auto drop-shadow-2xl`}
          style={{ filter: "drop-shadow(0 30px 60px rgba(0,0,0,0.6))" }}
        >
          <ellipse cx="400" cy="332" rx="340" ry="12" fill="#0a0b10" opacity="0.6" />
          <line x1="40" y1="332" x2="760" y2="332" stroke="var(--rim)" strokeWidth="1" opacity="0.25" strokeDasharray="2 8" />

          {/* Radar (emergency band) */}
          <motion.g style={{ opacity: radarOpacity }}>
            <circle className="radar-ring" cx="400" cy="250" r="46" style={{ animationDelay: "0s" }} />
            <circle className="radar-ring" cx="400" cy="250" r="46" style={{ animationDelay: "1s" }} />
            <circle className="radar-ring" cx="400" cy="250" r="46" style={{ animationDelay: "2s" }} />
          </motion.g>

          {/* Left wheel (tire + spinning spokes + disc) */}
          <motion.g style={{ transform: wheelLT, transformBox: "fill-box", transformOrigin: "center" }}>
            <circle cx="190" cy="276" r="44" fill="#0b0d12" stroke="var(--rim)" strokeWidth="2" />
            <g className="spin" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
              <circle cx="190" cy="276" r="26" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.85" />
              <path d="M190 250v52M164 276h52M172 258l36 36M208 258l-36 36" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.85" />
            </g>
            <circle cx="190" cy="276" r="17" fill="none" stroke="var(--accent-2)" strokeWidth="2" />
          </motion.g>

          {/* Right wheel */}
          <motion.g style={{ transform: wheelRT, transformBox: "fill-box", transformOrigin: "center" }}>
            <circle cx="622" cy="276" r="44" fill="#0b0d12" stroke="var(--rim)" strokeWidth="2" />
            <g className="spin" style={{ transformBox: "fill-box", transformOrigin: "center" }}>
              <circle cx="622" cy="276" r="26" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.85" />
              <path d="M622 250v52M596 276h52M604 258l-36 36M640 258l-36 36" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.85" />
            </g>
            <circle cx="622" cy="276" r="17" fill="none" stroke="var(--accent-2)" strokeWidth="2" />
          </motion.g>

          {/* Body */}
          <motion.g style={{ transform: bodyT, transformBox: "fill-box", transformOrigin: "center" }}>
            <path
              d="M62 258Q62 222 104 214L236 198H572L700 216Q742 224 742 256V276H62Z"
              fill="#1b1f27"
              stroke="var(--rim)"
              strokeWidth="1.6"
            />
            <path d="M120 132Q240 140 360 128" fill="none" stroke="var(--accent)" strokeWidth="2" opacity="0.7" />
          </motion.g>

          {/* Cabin */}
          <motion.g style={{ transform: cabT, transformBox: "fill-box", transformOrigin: "center" }}>
            <path d="M238 198L304 140Q314 130 334 130H500Q520 130 536 144L590 198Z" fill="#232833" stroke="var(--rim)" strokeWidth="1" />
            <path d="M326 142L300 192H412V142Z" fill="rgba(245,158,11,0.16)" stroke="var(--rim)" strokeWidth="1" />
            <path d="M424 142V192H566L522 148Q516 142 506 142Z" fill="rgba(245,158,11,0.16)" stroke="var(--rim)" strokeWidth="1" />
          </motion.g>

          {/* Hood */}
          <motion.g style={{ transform: hoodT, transformBox: "fill-box", transformOrigin: "center" }}>
            <path d="M590 198L700 216L704 228H590Z" fill="#1b1f27" stroke="var(--rim)" strokeWidth="1.6" />
            <circle cx="734" cy="238" r="30" fill="rgba(245,158,11,0.16)" />
            <circle cx="734" cy="238" r="5" fill="var(--accent)" />
          </motion.g>

          {/* Engine */}
          <motion.g style={{ transform: engT, transformBox: "fill-box", transformOrigin: "center" }}>
            <rect x="596" y="232" width="86" height="34" rx="6" fill="#1b1f27" stroke="var(--accent)" strokeWidth="1.6" />
            <path d="M610 232v-12h20v12M648 232v-16h24v16" fill="none" stroke="var(--accent)" strokeWidth="2" />
            <circle cx="624" cy="249" r="7" fill="var(--accent)" />
          </motion.g>

          {/* Battery */}
          <motion.g style={{ transform: batT, transformBox: "fill-box", transformOrigin: "center" }}>
            <rect x="352" y="168" width="96" height="46" rx="6" fill="#1b1f27" stroke="var(--accent)" strokeWidth="1.6" />
            <path
              d="M372 168v-9h14v9M414 168v-9h14v9M376 191h18M404 191h18M413 182v18"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
            />
          </motion.g>

          {/* Headlights + taillights */}
          <g>
            <rect x="356" y="108" width="16" height="10" rx="5" fill="var(--accent)" opacity="0.95" />
            <rect x="356" y="120" width="16" height="6" rx="3" fill="var(--accent)" opacity="0.6" />
            <rect x="52" y="112" width="10" height="10" rx="4" fill="var(--accent-2)" opacity="0.9" />
          </g>
        </svg>
      </motion.div>

      {/* Hotspots (HTML buttons for keyboard/ARIA) */}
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
            {active && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-60 motion-reduce:animate-none" />
            )}
          </button>
        );
      })}

      {/* HUD telemetry */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-white/10 bg-black/45 p-2 text-[10px] uppercase tracking-wider text-muted-foreground backdrop-blur-md">
          <span className="flex items-center gap-1"><Gauge className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.speed")}: 0 km/h</span>
          <span className="flex items-center gap-1"><ShieldAlert className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.status")}: {statusLabel}</span>
          <span className="flex items-center gap-1"><Radio className="h-3 w-3 text-[var(--accent)]" />{t("landing.hud.compatibility")}: {t("landing.hud.available")}</span>
          <span className="flex items-center gap-1">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            </span>
            {t("landing.hud.live")}
          </span>
        </div>
        <span className="pointer-events-auto rounded-lg bg-black/45 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur-md">
          {t("landing.showcase.hint")}
        </span>
      </div>

      {/* Controls */}
      {showControls && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 p-3">
          <div role="group" aria-label={t("landing.presets.label")} className="flex flex-wrap justify-center gap-1.5">
            {(Object.keys(PRESETS) as CarPreset[]).map((p) => (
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
          <div className="text-[10px] text-muted-foreground">{t("landing.showcase.explodedHint")}</div>
        </div>
      )}

      <style>{`
        @keyframes lc-pulse { 0%,100% { opacity: 0.45; transform: scale(1); } 50% { opacity: 0.85; transform: scale(1.06); } }
        @keyframes lc-spin { to { transform: rotate(360deg); } }
        @keyframes lc-radar { from { transform: scale(0.4); opacity: 0.8; } to { transform: scale(1.6); opacity: 0; } }
        .spin { animation: lc-spin 3.2s linear infinite; transform-box: fill-box; transform-origin: center; }
        .radar-ring { fill: none; stroke: var(--accent); stroke-width: 1.5; animation: lc-radar 3s ease-out infinite; transform-box: fill-box; transform-origin: center; }
        @media (prefers-reduced-motion: reduce) {
          .spin, .radar-ring { animation: none !important; }
        }
      `}</style>
    </div>
  );
}

export default InteractiveCarShowcase;