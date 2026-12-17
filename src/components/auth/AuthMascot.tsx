import {
  useCallback,
  useEffect,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { useLanguage } from "@/context/language-context-instance";

export type AuthMascotState =
  | "idle"
  | "focus-email"
  | "focus-password"
  | "peek-password"
  | "error"
  | "success";

interface AuthMascotProps {
  /** Current reactive state of the mascot. */
  state: AuthMascotState;
  /** Normalized eye-track progress (0 = look left, 1 = look right). Only used in focus-email. */
  lookProgress?: number;
  /** Responsive size: sm | md | lg. */
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<NonNullable<AuthMascotProps["size"]>, string> = {
  sm: "h-20 w-20 sm:h-24 sm:w-24",
  md: "h-24 w-24 sm:h-28 sm:w-28",
  lg: "h-24 w-24 sm:h-28 sm:w-28 lg:h-36 lg:w-36",
};

const DEFAULT_LOOK_PROGRESS = 0.5;

const HELMET_PATH =
  "M 42 92 C 42 34 158 34 158 92 C 158 118 136 142 100 142 C 64 142 42 118 42 92 Z";

const VISOR_PATH =
  "M 46 82 Q 100 60 154 82 L 154 90 Q 100 102 46 90 Z";

const FACE_PLATE_PATH =
  "M 50 94 Q 100 108 150 94 L 146 132 Q 100 142 54 132 Z";

const SMILE_PATH = "M 84 132 Q 100 140 116 132";
const BIG_SMILE_PATH = "M 80 130 Q 100 146 120 130";
const FROWN_PATH = "M 86 140 Q 100 126 114 140";

type EyeVariant = "normal" | "wide" | "happy";

interface MascotEyeProps {
  cx: number;
  cy: number;
  pupilOffset: number;
  variant: EyeVariant;
  hidden: boolean;
  testId?: string;
  pupilTestId?: string;
}

function MascotEye({
  cx,
  cy,
  pupilOffset,
  variant,
  hidden,
  testId,
  pupilTestId,
}: MascotEyeProps) {
  const eyeClassName = hidden ? "mascot-eye mascot-eye--hidden" : "mascot-eye";

  if (variant === "happy") {
    return (
      <g className={eyeClassName} data-testid={testId}>
        <path
          d={`M ${cx - 14} ${cy} Q ${cx} ${cy - 13} ${cx + 14} ${cy}`}
          fill="none"
          stroke="#F8FAFC"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
        <path
          d={`M ${cx - 9} ${cy + 4} Q ${cx} ${cy + 8} ${cx + 9} ${cy + 4}`}
          fill="none"
          stroke="#D8F338"
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.75"
        />
      </g>
    );
  }

  const isWide = variant === "wide";
  const rx = isWide ? 17 : 14;
  const ry = isWide ? 19 : 16;
  const pupilRadius = isWide ? 4.5 : 6;
  const pupilX = isWide ? cx : cx + pupilOffset;

  return (
    <g className={eyeClassName} data-testid={testId}>
      <ellipse
        cx={cx}
        cy={cy}
        rx={rx}
        ry={ry}
        fill="url(#am-eye-white)"
        stroke="#E2E8F0"
        strokeWidth="0.75"
      />
      <circle
        cx={pupilX}
        cy={cy}
        r={pupilRadius}
        fill="url(#am-pupil)"
        data-testid={pupilTestId}
      />
      <circle cx={pupilX - 2} cy={cy - 2.5} r={2.2} fill="#FFFFFF" opacity="0.9" />
      {isWide ? (
        <circle
          cx={cx}
          cy={cy}
          r={pupilRadius + 3}
          fill="none"
          stroke="#D8F338"
          strokeWidth="1"
          opacity="0.55"
        />
      ) : null}
    </g>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(query.matches);

    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return reducedMotion;
}

export function AuthMascot({
  state,
  lookProgress = DEFAULT_LOOK_PROGRESS,
  size = "md",
}: AuthMascotProps) {
  const { lang } = useLanguage();
  const isRtl = lang === "ar";
  const reducedMotion = usePrefersReducedMotion();

  const progress = Math.min(1, Math.max(0, lookProgress));
  const isFocusEmail = state === "focus-email";
  const isFocusPassword = state === "focus-password";
  const isPeekPassword = state === "peek-password";
  const isError = state === "error";
  const isSuccess = state === "success";

  const eyeCovered = isFocusPassword || isPeekPassword;
  const eyeVariant: EyeVariant = isSuccess ? "happy" : isError ? "wide" : "normal";

  // Pupils track the normalized look progress; RTL mirrors the gaze horizontally.
  const gaze = (progress - 0.5) * 10;
  const pupilOffset = isFocusEmail ? (isRtl ? -gaze : gaze) : 0;

  // Subtle head-yaw that follows the email field in focus-email. Mirrored in RTL.
  const lookYaw = isFocusEmail ? (isRtl ? -1 : 1) * (progress - 0.5) * 9 : 0;

  // Both hands cover the eyes for privacy; the peek lifts one hand slightly.
  const leftHandAngle = isFocusPassword ? -70 : isPeekPassword ? -58 : 0;
  const rightHandAngle = isFocusPassword || isPeekPassword ? 70 : 0;

  const handStyle = (angle: number, origin: string): CSSProperties => ({
    transform: `rotate(${angle}deg)`,
    transformBox: "view-box",
    transformOrigin: origin,
  });

  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (reducedMotion) return;

      const rect = event.currentTarget.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;

      setTilt({
        x: Math.max(-1, Math.min(1, ny)) * -9,
        y: Math.max(-1, Math.min(1, nx)) * 12,
      });
    },
    [reducedMotion],
  );

  const resetTilt = useCallback(() => setTilt({ x: 0, y: 0 }), []);

  const tiltStyle: CSSProperties = {
    transform: reducedMotion
      ? "none"
      : `rotateX(${tilt.x}deg) rotateY(${tilt.y + lookYaw}deg)`,
    transition: reducedMotion ? "none" : "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)",
    transformStyle: "preserve-3d",
  };

  const browStroke = isError ? "#F87171" : isSuccess ? "#FDBA74" : "#94A3B8";
  const leftBrowAngle = isError ? 8 : isSuccess ? -4 : 0;
  const rightBrowAngle = isError ? -8 : isSuccess ? 4 : 0;

  const cheekOpacity = isSuccess ? 0.5 : isError ? 0.2 : 0.3;

  return (
    <div
      className="mascot-scene inline-block"
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      onPointerCancel={resetTilt}
      style={{ perspective: "900px", perspectiveOrigin: "50% 60%" }}
    >
      <div className={isSuccess ? "mascot-bounce mascot-bounce--active" : "mascot-bounce"}>
        <div className={isError ? "mascot-shake mascot-shake--active" : "mascot-shake"}>
          <div className="mascot-tilt" style={tiltStyle}>
            <div className="mascot-breathe">
              <svg
                viewBox="0 0 200 200"
                className={`block overflow-visible ${SIZE_CLASSES[size]} mascot-state-${state}`}
                aria-hidden="true"
                data-testid="auth-mascot"
                data-state={state}
              >
                <defs>
                  <radialGradient id="am-halo" cx="50%" cy="45%" r="50%">
                    <stop offset="0%" stopColor="#D8F338" stopOpacity="0.22" />
                    <stop offset="55%" stopColor="#D8F338" stopOpacity="0.08" />
                    <stop offset="100%" stopColor="#D8F338" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="am-shadow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#020617" stopOpacity="0.55" />
                    <stop offset="55%" stopColor="#020617" stopOpacity="0.2" />
                    <stop offset="100%" stopColor="#020617" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="am-body" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#243044" />
                    <stop offset="100%" stopColor="#0B1220" />
                  </linearGradient>
                  <linearGradient id="am-helmet" x1="0.15" y1="0" x2="0.85" y2="1">
                    <stop offset="0%" stopColor="#3B4A63" />
                    <stop offset="45%" stopColor="#1E293B" />
                    <stop offset="100%" stopColor="#0F172A" />
                  </linearGradient>
                  <radialGradient id="am-helmet-shine" cx="34%" cy="24%" r="62%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.5" />
                    <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0" />
                  </radialGradient>
                  <linearGradient id="am-visor" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#1B2740" />
                    <stop offset="100%" stopColor="#070C16" />
                  </linearGradient>
                  <linearGradient id="am-sleeve" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#334155" />
                    <stop offset="100%" stopColor="#0F172A" />
                  </linearGradient>
                  <linearGradient id="am-glove" x1="0" y1="0" x2="0.4" y2="1">
                    <stop offset="0%" stopColor="#FBBF24" />
                    <stop offset="100%" stopColor="#C8EE2B" />
                  </linearGradient>
                  <radialGradient id="am-eye-white" cx="38%" cy="32%" r="72%">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="100%" stopColor="#DBE3EE" />
                  </radialGradient>
                  <radialGradient id="am-pupil" cx="40%" cy="35%" r="70%">
                    <stop offset="0%" stopColor="#1E293B" />
                    <stop offset="100%" stopColor="#020617" />
                  </radialGradient>
                </defs>

                {/* Ambient halo + soft ground contact shadow */}
                <ellipse cx="100" cy="92" rx="96" ry="92" fill="url(#am-halo)" />
                <ellipse cx="100" cy="192" rx="58" ry="8" fill="url(#am-shadow)" />

                {/* Body / shoulders */}
                <path
                  d="M 100 140 C 72 140 52 152 46 174 C 42 188 54 196 100 196 C 146 196 158 188 154 174 C 148 152 128 140 100 140 Z"
                  fill="url(#am-body)"
                />
                <path
                  d="M 80 142 Q 100 156 120 142"
                  fill="none"
                  stroke="#D8F338"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity="0.8"
                />
                <rect
                  x="82"
                  y="158"
                  width="36"
                  height="30"
                  rx="8"
                  fill="#0F172A"
                  stroke="#D8F338"
                  strokeOpacity="0.45"
                />
                <circle cx="100" cy="165" r="2.2" fill="#FDBA74" />
                <g>
                  <circle cx="100" cy="176" r="8" fill="none" stroke="#FDBA74" strokeWidth="2.5" />
                  <path
                    d="M 100 184 L 100 190"
                    stroke="#FDBA74"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </g>

                {/* Neck */}
                <rect x="90" y="130" width="20" height="20" rx="6" fill="#0F172A" />

                {/* Helmet shell */}
                <path d={HELMET_PATH} fill="url(#am-helmet)" stroke="#D8F338" strokeWidth="2.5" />
                <path d={HELMET_PATH} fill="url(#am-helmet-shine)" />

                {/* Top specular + cool rim on the left, warm rim on the right */}
                <ellipse
                  cx="82"
                  cy="54"
                  rx="30"
                  ry="11"
                  fill="#FFFFFF"
                  opacity="0.26"
                  transform="rotate(-18 82 54)"
                />
                <circle cx="66" cy="48" r="3.2" fill="#FFFFFF" opacity="0.5" />
                <path
                  d="M 150 78 C 156 96 146 116 124 124"
                  fill="none"
                  stroke="#FDBA74"
                  strokeWidth="3"
                  strokeLinecap="round"
                  opacity="0.75"
                />
                <path
                  d="M 50 80 C 44 100 54 118 74 124"
                  fill="none"
                  stroke="#7DD3FC"
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.25"
                />

                {/* Side headset pods */}
                <g>
                  <rect x="32" y="84" width="20" height="34" rx="8" fill="#1E293B" stroke="#D8F338" strokeOpacity="0.55" />
                  <rect x="148" y="84" width="20" height="34" rx="8" fill="#1E293B" stroke="#D8F338" strokeOpacity="0.55" />
                  <path d="M 37 94 L 45 94 M 37 101 L 45 101" stroke="#64748B" strokeWidth="2" strokeLinecap="round" />
                  <path d="M 155 94 L 163 94 M 155 101 L 163 101" stroke="#64748B" strokeWidth="2" strokeLinecap="round" />
                  <circle cx="42" cy="110" r="2.4" fill="#D8F338" />
                  <circle cx="158" cy="110" r="2.4" fill="#D8F338" />
                </g>

                {/* Visor + face plate */}
                <path d={VISOR_PATH} fill="url(#am-visor)" stroke="#D8F338" strokeWidth="2" />
                <path
                  d="M 62 76 Q 100 64 138 76"
                  fill="none"
                  stroke="#7DD3FC"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  opacity="0.4"
                />
                <path d="M 104 68 L 118 68" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.5" />
                <path d={FACE_PLATE_PATH} fill="#111C2E" opacity="0.72" />

                {/* Brows */}
                <g className="mascot-brows">
                  <path
                    d="M 58 96 Q 72 88 86 96"
                    fill="none"
                    stroke={browStroke}
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="mascot-brow"
                    style={{
                      transform: `rotate(${leftBrowAngle}deg)`,
                      transformBox: "view-box",
                      transformOrigin: "72px 94px",
                    }}
                  />
                  <path
                    d="M 114 96 Q 128 88 142 96"
                    fill="none"
                    stroke={browStroke}
                    strokeWidth="3"
                    strokeLinecap="round"
                    className="mascot-brow"
                    style={{
                      transform: `rotate(${rightBrowAngle}deg)`,
                      transformBox: "view-box",
                      transformOrigin: "128px 94px",
                    }}
                  />
                </g>

                {/* Eyes */}
                <MascotEye
                  cx={74}
                  cy={116}
                  pupilOffset={pupilOffset}
                  variant={eyeVariant}
                  hidden={eyeCovered}
                  testId="mascot-eye-left"
                  pupilTestId="mascot-pupil-left"
                />
                <MascotEye
                  cx={126}
                  cy={116}
                  pupilOffset={pupilOffset}
                  variant={eyeVariant}
                  hidden={eyeCovered}
                  testId="mascot-eye-right"
                  pupilTestId="mascot-pupil-right"
                />

                {/* Cheeks */}
                <circle cx="56" cy="132" r="6.5" fill="#D8F338" opacity={cheekOpacity} className="mascot-cheek" />
                <circle cx="144" cy="132" r="6.5" fill="#D8F338" opacity={cheekOpacity} className="mascot-cheek" />

                {/* Mouth: crossfaded smile / big smile / frown */}
                <g className="mascot-mouth" data-testid="mascot-mouth">
                  <path
                    d={SMILE_PATH}
                    fill="none"
                    stroke="#FDBA74"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    className="mascot-mouth-path"
                    style={{ opacity: isError || isSuccess ? 0 : 1 }}
                  />
                  <path
                    d={BIG_SMILE_PATH}
                    fill="none"
                    stroke="#FBBF24"
                    strokeWidth="4"
                    strokeLinecap="round"
                    className="mascot-mouth-path"
                    style={{ opacity: isSuccess ? 1 : 0 }}
                  />
                  <path
                    d={FROWN_PATH}
                    fill="none"
                    stroke="#EF4444"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    className="mascot-mouth-path"
                    style={{ opacity: isError ? 1 : 0 }}
                  />
                </g>

                {/* Arms + gloves (in front so the privacy gesture covers the eyes) */}
                <g className="mascot-hand" style={handStyle(leftHandAngle, "40px 132px")} data-testid="mascot-hand-left">
                  <path
                    d="M 40 132 L 60 150 L 72 160"
                    fill="none"
                    stroke="url(#am-sleeve)"
                    strokeWidth="16"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path d="M 66 156 L 78 160" stroke="#D8F338" strokeWidth="4" strokeLinecap="round" opacity="0.85" />
                  <circle cx="74" cy="162" r="15" fill="url(#am-glove)" />
                  <path
                    d="M 68 158 Q 74 154 80 158"
                    fill="none"
                    stroke="#78350F"
                    strokeWidth="2"
                    strokeLinecap="round"
                    opacity="0.45"
                  />
                  <path d="M 69 166 L 81 166" stroke="#78350F" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
                </g>

                <g className="mascot-hand" style={handStyle(rightHandAngle, "160px 132px")} data-testid="mascot-hand-right">
                  <path
                    d="M 160 132 L 140 150 L 128 160"
                    fill="none"
                    stroke="url(#am-sleeve)"
                    strokeWidth="16"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path d="M 134 156 L 122 160" stroke="#D8F338" strokeWidth="4" strokeLinecap="round" opacity="0.85" />
                  <circle cx="126" cy="162" r="15" fill="url(#am-glove)" />
                  <path
                    d="M 120 158 Q 126 154 132 158"
                    fill="none"
                    stroke="#78350F"
                    strokeWidth="2"
                    strokeLinecap="round"
                    opacity="0.45"
                  />
                  <path d="M 119 166 L 131 166" stroke="#78350F" strokeWidth="2" strokeLinecap="round" opacity="0.35" />
                </g>

                {/* Celebration sparkles */}
                <g
                  className="mascot-sparkles"
                  opacity={isSuccess ? 1 : 0}
                  style={{ transition: "opacity 400ms ease" }}
                >
                  <path
                    d="M 0 -10 L 2.5 -2.5 L 10 0 L 2.5 2.5 L 0 10 L -2.5 2.5 L -10 0 L -2.5 -2.5 Z"
                    fill="#FDBA74"
                    transform="translate(38 58) scale(0.9)"
                  />
                  <path
                    d="M 0 -10 L 2.5 -2.5 L 10 0 L 2.5 2.5 L 0 10 L -2.5 2.5 L -10 0 L -2.5 -2.5 Z"
                    fill="#FBBF24"
                    transform="translate(164 74) scale(1.15)"
                  />
                  <path
                    d="M 0 -10 L 2.5 -2.5 L 10 0 L 2.5 2.5 L 0 10 L -2.5 2.5 L -10 0 L -2.5 -2.5 Z"
                    fill="#FDE68A"
                    transform="translate(48 148) scale(0.8)"
                  />
                </g>
              </svg>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

AuthMascot.displayName = "AuthMascot";