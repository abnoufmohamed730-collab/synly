import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "framer-motion";
import { useLanguage } from "../../context/language-context-instance";
import { Armchair, Battery, ChevronLeft, ChevronRight, CircleDashed, Fuel, Gauge, Lightbulb, Radio, RotateCcw, ShieldAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type CarPreset = "slylyAmber" | "neonAmber" | "stealthSlate";
export type HotspotId = "engine" | "battery" | "brakes" | "tires" | "fuel" | "cabin" | "body";

interface InteractiveCarShowcaseProps {
  /** Scroll-driven 0..1 progress; parts separate then re-assemble (sin curve). */
  explodeAmount: MotionValue<number>;
  onHotspot?: (id: HotspotId) => void;
  /** Show preset switcher + hints (false for the scroll-driven stage). */
  showControls?: boolean;
  className?: string;
}

const SCENE_WIDTH = 1000;
const SCENE_HEIGHT = 640;

const PRESETS: Record<CarPreset, { accent: string; accent2: string; rim: string; underglow: string; glow: string }> = {
  slylyAmber: { accent: "#D8F338", accent2: "#C8EE2B", rim: "#E8FF6A", underglow: "#D8F338", glow: "rgba(216,243,56,0.55)" },
  neonAmber: { accent: "#E8FF6A", accent2: "#C8EE2B", rim: "#F2FF8A", underglow: "#B9E300", glow: "rgba(200,238,43,0.5)" },
  stealthSlate: { accent: "#94A3B8", accent2: "#64748B", rim: "#CBD5E1", underglow: "#475569", glow: "rgba(148,163,184,0.35)" },
};

const HOTSPOTS: ReadonlyArray<{
  id: HotspotId;
  icon: LucideIcon;
  left: number;
  top: number;
  label: string;
  service: string;
}> = [
  { id: "engine", icon: Gauge, left: 77, top: 67, label: "landing.hotspot.engine", service: "landing.hotspot.engineService" },
  { id: "battery", icon: Battery, left: 42, top: 70, label: "landing.hotspot.battery", service: "landing.hotspot.batteryService" },
  { id: "brakes", icon: CircleDashed, left: 20.5, top: 80, label: "landing.hotspot.brakes", service: "landing.hotspot.brakesService" },
  { id: "tires", icon: CircleDashed, left: 27, top: 78, label: "landing.hotspot.tires", service: "landing.hotspot.tiresService" },
  { id: "fuel", icon: Fuel, left: 62, top: 72, label: "landing.hotspot.fuel", service: "landing.hotspot.fuelService" },
  { id: "cabin", icon: Armchair, left: 47, top: 38, label: "landing.hotspot.cabin", service: "landing.hotspot.cabinService" },
  { id: "body", icon: Lightbulb, left: 72, top: 52, label: "landing.hotspot.body", service: "landing.hotspot.bodyService" },
];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
type Vec3 = readonly [number, number, number];

/**
 * Builds a 3D transform for one exploded part. `base` is the rest position in
 * scene pixels (center), `burst` is the additional offset at full separation,
 * and rotations stay subtle so the silhouette stays readable.
 */
function usePartTransform(
  sep: MotionValue<number>,
  base: Vec3,
  burst: Vec3,
  rotBase: Vec3 = [0, 0, 0],
  rotBurst: Vec3 = [0, 0, 0],
): MotionValue<string> {
  return useTransform(sep, (s) => {
    const x = base[0] + burst[0] * s;
    const y = base[1] + burst[1] * s;
    const z = base[2] + burst[2] * s;
    const rx = rotBase[0] + rotBurst[0] * s;
    const ry = rotBase[1] + rotBurst[1] * s;
    const rz = rotBase[2] + rotBurst[2] * s;
    return `translate(-50%,-50%) translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;
  });
}

function WheelAssembly({
  transform,
  label,
  left,
  top,
}: {
  transform: MotionValue<string>;
  label: string;
  left: number;
  top: number;
}) {
  return (
    <motion.div
      style={{
        left,
        top,
        width: 210,
        height: 210,
        transform,
        transformStyle: "preserve-3d",
      }}
      className="absolute"
      role="img"
      aria-label={label}
    >
      {/* Tire with a transparent center so the rim/disc read through it */}
      <div
        className="absolute inset-0 rounded-full border-2 border-[var(--rim)]"
        style={{
          background: "radial-gradient(circle, transparent 0 40%, #0b0d12 42% 100%)",
          transform: "translateZ(0px)",
        }}
      />
      {/* Brake rotor inside the wheel */}
      <div
        className="absolute rounded-full border-[3px] border-[var(--accent-2)] bg-[rgba(217,119,6,0.14)]"
        style={{ left: "21%", top: "21%", width: "58%", height: "58%", transform: "translateZ(-40px)" }}
      />
      {/* Rim */}
      <div
        className="absolute rounded-full border-2 border-[var(--rim)] bg-[radial-gradient(circle_at_50%_40%,#39404d,#0b0d12)]"
        style={{ left: "28%", top: "28%", width: "44%", height: "44%", transform: "translateZ(24px)" }}
      />
      {/* Spinning spokes */}
      <div className="lc-spin absolute" style={{ left: "16%", top: "16%", width: "68%", height: "68%", transform: "translateZ(36px)" }}>
        <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
          <g stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" opacity="0.9">
            <path d="M50 12v76M12 50h76M23 23l54 54M77 23L23 77" />
          </g>
          <circle cx="50" cy="50" r="9" fill="var(--accent-2)" />
        </svg>
      </div>
      {/* Caliper */}
      <div
        className="absolute rounded-full bg-[var(--accent)] shadow-[0_0_18px_var(--glow)]"
        style={{ left: "38%", top: "4%", width: "24%", height: "12%", transform: "translateZ(48px) rotate(18deg)" }}
      />
    </motion.div>
  );
}

function BrakeRotor({
  transform,
  label,
  left,
  top,
}: {
  transform: MotionValue<string>;
  label: string;
  left: number;
  top: number;
}) {
  return (
    <motion.div
      style={{ left, top, width: 140, height: 140, transform, transformStyle: "preserve-3d" }}
      className="absolute rounded-full border-[3px] border-[var(--accent-2)] bg-[rgba(217,119,6,0.12)]"
      role="img"
      aria-label={label}
    >
      <div className="lc-spin absolute inset-[16%]">
        <svg viewBox="0 0 100 100" className="h-full w-full" aria-hidden="true">
          <g stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" opacity="0.8">
            <path d="M50 10v80M10 50h80M22 22l56 56M78 22L22 78" />
          </g>
        </svg>
      </div>
      <div className="absolute left-1/2 top-1/2 h-1/4 w-1/4 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent-2)]" />
    </motion.div>
  );
}

/** Fuel / petrol tank + filler cap + line, extracted on its own path. */
function FuelAssembly({
  transform,
  label,
  left,
  top,
}: {
  transform: MotionValue<string>;
  label: string;
  left: number;
  top: number;
}) {
  return (
    <motion.div
      style={{ left, top, width: 210, height: 130, transform, transformStyle: "preserve-3d" }}
      className="absolute"
      role="img"
      aria-label={label}
    >
      {/* Tank body */}
      <div
        className="absolute inset-x-6 top-6 bottom-6 rounded-2xl border border-[var(--accent)]/50 bg-[linear-gradient(180deg,#232836,#0c0e13)]"
        style={{ transform: "translateZ(10px)" }}
      >
        <div className="absolute inset-3 rounded-xl [background:repeating-linear-gradient(90deg,transparent_0_22px,rgba(216,243,56,0.14)_22px_26px)]" />
      </div>
      {/* Filler cap */}
      <div
        className="absolute left-1/2 top-2 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full border border-[var(--accent)]/70 bg-[var(--accent)]/20"
        style={{ transform: "translateZ(28px)" }}
      >
        <Fuel className="h-4 w-4 text-[var(--accent)]" />
      </div>
      {/* Filler neck / line */}
      <div
        className="absolute left-1/2 top-11 h-1.5 w-24 -translate-x-1/2 rounded-full bg-[var(--accent)]/45"
        style={{ transform: "translateZ(20px)" }}
      />
      {/* Vents */}
      <div className="absolute inset-x-12 bottom-2 flex justify-center gap-1">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="h-2 w-3 rounded-sm bg-[var(--accent)]/30"
            style={{ transform: "translateZ(6px)" }}
          />
        ))}
      </div>
    </motion.div>
  );
}

export function InteractiveCarShowcase({
  explodeAmount,
  onHotspot,
  showControls = true,
  className,
}: InteractiveCarShowcaseProps) {
  const { t } = useLanguage();
  const reduced = useReducedMotion();

  const [preset, setPreset] = useState<CarPreset>("slylyAmber");
  const [activeHotspot, setActiveHotspot] = useState<HotspotId | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  // Horizontal orbit: drag (direct, responsive) + scroll progression (additive).
  const dragYaw = useMotionValue(0);
  const pointerY = useMotionValue(0);
  const smoothY = useSpring(pointerY, { stiffness: 90, damping: 22, mass: 0.8 });

  // Drag state for pointer-captured orbit (no global listeners -> clean unmount).
  const dragState = useRef<{ active: boolean; startX: number; startYaw: number }>({
    active: false,
    startX: 0,
    startYaw: 0,
  });

  const palette = PRESETS[preset];

  // Separation curve: 0 at both ends, peaks mid-track (parts re-assemble by 100%).
  // Reduced-motion users get a static assembled vehicle rather than scroll-driven transforms.
  const sep = useTransform(explodeAmount, (v) => (reduced ? 0 : Math.sin(clamp(v) * Math.PI)));

  // Scroll-driven yaw (up to ~140deg) and camera zoom; drag yaw adds on top for full 360.
  const scrollYaw = useTransform(explodeAmount, (v) => (reduced ? 0 : v * 140));
  const camScale = useTransform(sep, (s) => 1 + s * 0.045);
  const cameraTransform = useMotionTemplate`scale(${camScale}) rotateY(${dragYaw}deg) rotateY(${scrollYaw}deg)`;

  // Subtle vertical pitch on hover (drag handles horizontal orbit).
  const pitch = useTransform(smoothY, (y) => (reduced ? 0 : -y * 6));
  const tiltTransform = useMotionTemplate`rotateX(${pitch}deg)`;

  // Radar visibility in the emergency band of the track.
  const radarOpacity = useTransform(explodeAmount, (v) =>
    reduced ? 0 : v > 0.26 && v < 0.74 ? 1 : 0,
  ) as MotionValue<number>;

  // Multi-plane layers: chassis/underbody (deep), cabin/hood (mid), engine/
  // battery (deep and high), wheels/brake rotors (near/deep), suspension.
  const chassisT = usePartTransform(sep, [500, 400, -80], [0, 8, -40]);
  const underbodyT = usePartTransform(sep, [500, 470, -160], [0, 14, -80]);
  const cabinT = usePartTransform(sep, [470, 330, 90], [0, -48, 70], [0, 0, 0], [0, -2, 0]);
  const hoodT = usePartTransform(sep, [770, 360, 160], [0, -70, 130], [-12, 0, 0]);
  const engineT = usePartTransform(sep, [770, 470, -180], [0, -120, -120], [0, 0, 0], [0, -4, 0]);
  const batteryT = usePartTransform(sep, [420, 480, -220], [0, -160, -140], [0, 0, 0], [0, -3, 0]);
  const fuelT = usePartTransform(sep, [560, 480, -200], [0, -120, -160], [0, 0, 0], [0, -4, 0]);
  const wheelLT = usePartTransform(sep, [270, 500, -100], [-100, 12, -110]);
  const wheelRT = usePartTransform(sep, [750, 500, -100], [100, 12, -110]);
  const brakeLT = usePartTransform(sep, [205, 510, -260], [-150, 24, -140]);
  const brakeRT = usePartTransform(sep, [815, 510, -260], [150, 24, -140]);
  const suspLT = usePartTransform(sep, [330, 450, -140], [-90, 0, -90], [-24, 0, 0], [-8, 0, 0]);
  const suspRT = usePartTransform(sep, [690, 450, -140], [90, 0, -90], [24, 0, 0], [8, 0, 0]);
  const headlightT = usePartTransform(sep, [885, 355, 220], [0, -50, 140]);
  const taillightT = usePartTransform(sep, [105, 355, 220], [0, -50, 140]);

  // Keep the fixed 1000x640 stage scaled to the available viewport.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      const next = Math.min(1.15, el.clientWidth / SCENE_WIDTH, el.clientHeight / SCENE_HEIGHT);
      setScale((prev) => (Math.abs(prev - next) > 0.002 ? next : prev));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = { active: true, startX: event.clientX, startYaw: dragYaw.get() };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reduced) return;
    if (dragState.current.active) {
      const dx = event.clientX - dragState.current.startX;
      dragYaw.set(dragState.current.startYaw + dx * 0.45);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pointerY.set(((event.clientY - rect.top) / rect.height) * 2 - 1);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragState.current.active = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const rotateBy = (deg: number) => {
    if (!reduced) dragYaw.set(dragYaw.get() + deg);
  };
  const resetOrbit = () => {
    dragYaw.set(0);
  };

  const selectHotspot = (id: HotspotId) => {
    setActiveHotspot(id);
    onHotspot?.(id);
  };

  const statusLabel = activeHotspot
    ? t(HOTSPOTS.find((h) => h.id === activeHotspot)?.service ?? "landing.hud.live")
    : t("landing.hud.live");

  const orbitBtn =
    "inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-900/15 bg-[var(--lc-panel)] text-[var(--lc-muted)] transition-colors hover:text-[var(--lc-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] dark:border-white/15";

  return (
    <div
      ref={viewportRef}
      role="group"
      aria-roledescription="interactive 3D vehicle showcase"
      aria-label={`${t("landing.hero.badge")} — ${HOTSPOTS.map((h) => t(h.label)).join(", ")}`}
      className={[
        "lc-root relative mx-auto aspect-[1000/640] w-full select-none overflow-hidden rounded-3xl border border-slate-900/10 bg-[#eef2f8] text-slate-900 shadow-2xl shadow-black/10 dark:border-white/10 dark:bg-[#07080d] dark:text-slate-100 dark:shadow-black/60",
        className ?? "",
      ].join(" ")}
      style={
        {
          perspective: "1400px",
          "--accent": palette.accent,
          "--accent-2": palette.accent2,
          "--rim": palette.rim,
          "--underglow": palette.underglow,
          "--glow": palette.glow,
        } as CSSProperties
      }
    >
      <style>{`
        .lc-root {
          --lc-grid: rgba(10, 14, 23, 0.16);
          --lc-panel: rgba(255, 255, 255, 0.78);
          --lc-text: #0a0e17;
          --lc-muted: #4d586b;
        }
        .dark .lc-root {
          --lc-grid: rgba(180, 200, 230, 0.16);
          --lc-panel: rgba(14, 19, 30, 0.72);
          --lc-text: #eef2f8;
          --lc-muted: #9aa6ba;
        }
        .lc-floor {
          background-image:
            linear-gradient(to right, var(--lc-grid) 1px, transparent 1px),
            linear-gradient(to bottom, var(--lc-grid) 1px, transparent 1px);
          background-size: 64px 64px;
          -webkit-mask-image: radial-gradient(ellipse at 50% 45%, #000 15%, transparent 78%);
          mask-image: radial-gradient(ellipse at 50% 45%, #000 15%, transparent 78%);
        }
        .lc-spin {
          animation: lc-spin 4s linear infinite;
          transform-style: preserve-3d;
        }
        @keyframes lc-spin {
          to {
            transform: rotate(360deg);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .lc-spin {
            animation: none !important;
          }
        }
      `}</style>

      <motion.div
        style={{ transform: cameraTransform, transformOrigin: "50% 50%" }}
        className="absolute inset-0 [transform-style:preserve-3d]"
        aria-hidden="true"
      >
        <motion.div style={{ transform: tiltTransform }} className="absolute inset-0 [transform-style:preserve-3d]">
          <div
            className="absolute left-1/2 top-1/2 [transform-style:preserve-3d]"
            style={{
              width: SCENE_WIDTH,
              height: SCENE_HEIGHT,
              marginLeft: -SCENE_WIDTH / 2,
              marginTop: -SCENE_HEIGHT / 2,
              transform: `scale(${scale})`,
            }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* Studio floor grid (true 3D plane, recedes below the car) */}
            <div
              aria-hidden="true"
              className="lc-floor absolute rounded-[50%] bg-[radial-gradient(circle_at_50%_50%,var(--glow)_0%,transparent_62%)] opacity-70"
              style={{
                left: 500,
                top: 650,
                width: 1500,
                height: 380,
                transform: "translate(-50%,-50%) rotateX(78deg) translateZ(-300px)",
                transformStyle: "preserve-3d",
              }}
            />

            {/* Underglow / stage light */}
            <div
              aria-hidden="true"
              className="absolute rounded-full blur-3xl"
              style={{
                left: 500,
                top: 590,
                width: 820,
                height: 260,
                transform: "translate(-50%,-50%) translateZ(-220px)",
                background: "var(--underglow)",
                opacity: 0.45,
              }}
            />

            {/* Chassis / underbody */}
            <motion.div
              style={{ left: 500, top: 400, width: 680, height: 120, transform: chassisT, transformStyle: "preserve-3d" }}
              className="absolute [clip-path:polygon(8%_18%,22%_0,78%_0,92%_18%,100%_55%,88%_100%,12%_100%,0_55%)] rounded-[24px] border border-[var(--rim)]/50 bg-[linear-gradient(180deg,#2a2f39,#101218)]"
            >
              <div className="absolute inset-x-10 top-3 h-2 rounded-full bg-[linear-gradient(90deg,transparent,var(--accent),transparent)] opacity-80" />
              <div className="absolute inset-x-16 bottom-4 h-2 rounded-full bg-black/45" />
            </motion.div>
            <motion.div
              style={{ left: 500, top: 470, width: 600, height: 84, transform: underbodyT, transformStyle: "preserve-3d" }}
              className="absolute [clip-path:polygon(12%_100%,20%_8%,80%_8%,88%_100%)] rounded-[20px] border border-white/10 bg-[#0a0c11]"
            />

            {/* Cabin */}
            <motion.div
              style={{ left: 470, top: 330, width: 420, height: 280, transform: cabinT, transformStyle: "preserve-3d" }}
              className="absolute"
            >
              <div className="absolute inset-0 [clip-path:polygon(20%_100%,28%_42%,42%_6%,58%_6%,72%_42%,80%_100%)] border border-[var(--rim)]/40 bg-[linear-gradient(160deg,#1d212b,#0b0d12)]" />
              <div
                className="absolute h-[32%] w-[24%] rounded-l-xl border border-[var(--accent)]/40 bg-[rgba(245,158,11,0.16)]"
                style={{ left: "37%", top: "46%", transform: "translate(-50%,-50%) translateZ(34px) rotateY(-14deg)" }}
              />
              <div
                className="absolute h-[32%] w-[24%] rounded-r-xl border border-[var(--accent)]/40 bg-[rgba(245,158,11,0.16)]"
                style={{ left: "64%", top: "46%", transform: "translate(-50%,-50%) translateZ(34px) rotateY(14deg)" }}
              />
              <div className="absolute left-[24%] top-[58%] h-[7%] w-[52%] rounded-full bg-[var(--accent)]/30 blur-sm" />
            </motion.div>

            {/* Hood */}
            <motion.div
              style={{ left: 770, top: 360, width: 250, height: 150, transform: hoodT, transformStyle: "preserve-3d" }}
              className="absolute [clip-path:polygon(0_42%,18%_0,100%_24%,82%_100%,0_100%)] border border-[var(--rim)]/60 bg-[linear-gradient(160deg,#2b303b,#111319)]"
            >
              <div className="absolute left-[58%] top-[46%] h-[18%] w-[30%] rounded-full bg-[var(--accent)] shadow-[0_0_22px_var(--glow)]" />
            </motion.div>

            {/* Engine */}
            <motion.div
              style={{ left: 770, top: 470, width: 230, height: 150, transform: engineT, transformStyle: "preserve-3d" }}
              className="absolute rounded-2xl border border-[var(--accent)]/50 bg-[linear-gradient(180deg,#242833,#0d0f14)]"
            >
              <div className="absolute inset-3 rounded-lg [background:repeating-linear-gradient(180deg,transparent_0_8px,rgba(245,158,11,0.2)_8px_10px)]" />
              <div className="absolute left-1/2 top-1/2 h-12 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)] shadow-[0_0_26px_var(--glow)]" />
            </motion.div>

            {/* Battery */}
            <motion.div
              style={{ left: 420, top: 480, width: 310, height: 150, transform: batteryT, transformStyle: "preserve-3d" }}
              className="absolute rounded-2xl border border-[var(--accent)]/50 bg-[linear-gradient(180deg,#1f2430,#0b0d12)]"
            >
              <div className="absolute inset-3 rounded-lg [background:repeating-linear-gradient(90deg,transparent_0_26px,rgba(245,158,11,0.16)_26px_30px)]" />
              <div className="absolute left-6 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--accent)]/50 text-[10px] font-bold text-[var(--accent)]">
                SY
              </div>
            </motion.div>

            {/* Fuel / petrol assembly (explodes on its own path) */}
            <FuelAssembly transform={fuelT} label={t("landing.hotspot.fuel")} left={560} top={480} />

            {/* Wheels (tire + rotor + rim + spokes + caliper) */}
            <WheelAssembly transform={wheelLT} label="Front-left wheel / brakes" left={270} top={500} />
            <WheelAssembly transform={wheelRT} label="Front-right wheel / brakes" left={750} top={500} />

            {/* Exploded brake rotors */}
            <BrakeRotor transform={brakeLT} label="Left brake rotor" left={205} top={510} />
            <BrakeRotor transform={brakeRT} label="Right brake rotor" left={815} top={510} />

            {/* Suspension arms */}
            <motion.div
              style={{ left: 330, top: 450, width: 190, height: 20, transform: suspLT, transformStyle: "preserve-3d" }}
              className="absolute rounded-full bg-[linear-gradient(90deg,var(--accent-2),#39404d)] shadow-lg"
            >
              <div className="absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border border-[var(--rim)] bg-[#14171d]" />
              <div className="absolute right-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border border-[var(--rim)] bg-[#14171d]" />
            </motion.div>
            <motion.div
              style={{ left: 690, top: 450, width: 190, height: 20, transform: suspRT, transformStyle: "preserve-3d" }}
              className="absolute rounded-full bg-[linear-gradient(90deg,#39404d,var(--accent-2))] shadow-lg"
            >
              <div className="absolute left-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border border-[var(--rim)] bg-[#14171d]" />
              <div className="absolute right-1 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border border-[var(--rim)] bg-[#14171d]" />
            </motion.div>

            {/* Lights */}
            <motion.div
              style={{ left: 885, top: 355, width: 64, height: 42, transform: headlightT, transformStyle: "preserve-3d" }}
              className="absolute rounded-full bg-[var(--accent)] shadow-[0_0_28px_var(--glow)]"
            />
            <motion.div
              style={{ left: 105, top: 355, width: 54, height: 40, transform: taillightT, transformStyle: "preserve-3d" }}
              className="absolute rounded-full bg-[var(--accent-2)] opacity-90 shadow-[0_0_24px_var(--glow)]"
            />
          </div>
        </motion.div>
      </motion.div>

      {/* Radar (emergency band) */}
      <motion.div
        className="pointer-events-none absolute left-1/2 top-[43%] z-10 -translate-x-1/2 -translate-y-1/2"
        style={{ opacity: radarOpacity }}
        aria-hidden="true"
      >
        <div className="lc-spin relative h-40 w-40 [animation-duration:3s]">
          <div className="absolute inset-0 rounded-full border border-[var(--accent)]/40" />
          <div className="absolute inset-[30%] rounded-full border border-[var(--accent)]/40" />
          <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--accent)]" />
        </div>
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
            className="absolute z-30 flex h-9 w-9 items-center justify-center rounded-full border border-[var(--rim)]/70 bg-black/55 text-[var(--accent)] shadow-lg backdrop-blur-sm transition-all hover:scale-110 hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-black"
            style={{ left: `${hotspot.left}%`, top: `${hotspot.top}%`, transform: "translate(-50%,-50%)" }}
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
        <div className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-slate-900/10 bg-[var(--lc-panel)] p-2 text-[10px] uppercase tracking-wider text-[var(--lc-muted)] backdrop-blur-md dark:border-white/10">
          <span className="flex items-center gap-1">
            <Gauge className="h-3 w-3 text-[var(--accent)]" />
            {t("landing.hud.speed")}: 0 km/h
          </span>
          <span className="flex items-center gap-1">
            <ShieldAlert className="h-3 w-3 text-[var(--accent)]" />
            {t("landing.hud.status")}: {statusLabel}
          </span>
          <span className="flex items-center gap-1">
            <Radio className="h-3 w-3 text-[var(--accent)]" />
            {t("landing.hud.compatibility")}: {t("landing.hud.available")}
          </span>
          <span className="flex items-center gap-1">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
            </span>
            {t("landing.hud.live")}
          </span>
        </div>
        <span className="pointer-events-auto rounded-lg bg-[var(--lc-panel)] px-2 py-1 text-[10px] text-[var(--lc-muted)] backdrop-blur-md">
          {t("landing.showcase.hint")}
        </span>
      </div>

      {/* Controls */}
      {showControls && (
        <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 p-3">
          <div role="group" aria-label={t("landing.orbit.label")} className="flex items-center gap-1.5">
            <button type="button" onClick={() => rotateBy(-45)} aria-label={t("landing.orbit.prev")} className={orbitBtn}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" onClick={resetOrbit} aria-label={t("landing.orbit.reset")} className={orbitBtn}>
              <RotateCcw className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => rotateBy(45)} aria-label={t("landing.orbit.next")} className={orbitBtn}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div role="group" aria-label={t("landing.presets.label")} className="flex flex-wrap justify-center gap-1.5">
            {(Object.keys(PRESETS) as CarPreset[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPreset(p)}
                aria-pressed={preset === p}
                className="rounded-full border border-slate-900/15 bg-[var(--lc-panel)] px-2.5 py-1 text-[10px] font-medium text-[var(--lc-muted)] transition-colors hover:text-[var(--lc-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] dark:border-white/15"
              >
                {t(`landing.preset.${p}`)}
              </button>
            ))}
          </div>
          <div className="text-[10px] text-[var(--lc-muted)]">{t("landing.showcase.explodedHint")}</div>
        </div>
      )}
    </div>
  );
}

export default InteractiveCarShowcase;