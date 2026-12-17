import { useCallback, useEffect, useRef } from "react";
import { useLanguage } from "@/context/language-context-instance";

type MascotState =
  | "idle"
  | "focus-email"
  | "focus-password"
  | "peek-password"
  | "error"
  | "success";

interface AuthMascotProps {
  /** Current reactive state of the mascot. */
  state: MascotState;
  /** Normalized eye-track progress (0 = look left, 1 = look right). Only used in focus-email. */
  lookProgress?: number;
  /** Responsive size: sm | md | lg. */
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<string, string> = {
  sm: "w-16 h-16",
  md: "w-24 h-24",
  lg: "w-36 h-36",
};

export function AuthMascot({
  state,
  lookProgress = 0.5,
  size = "md",
}: AuthMascotProps) {
  const { lang } = useLanguage();
  const isRtl = lang === "ar";

  // Clamp lookProgress to 0..1
  const progress = Math.min(1, Math.max(0, lookProgress));

  // Eye-track pupil offset: -6..+6 px. Mirror horizontally in RTL.
  const rawOffset = (progress - 0.5) * 12; // -6 to +6
  const pupilOffset = isRtl ? -rawOffset : rawOffset;

  // State-driven booleans
  const isError = state === "error";
  const isSuccess = state === "success";
  const isFocusPassword = state === "focus-password";
  const isPeekPassword = state === "peek-password";
  const isFocusEmail = state === "focus-email";
  const isIdle = state === "idle";

  // Mouth path per state
  const mouthPath =
    isError || isSuccess
      ? "M 80 118 Q 100 128 120 118"
      : "M 85 115 Q 100 125 115 115";

  // Eyebrow rotation for error (angled down / worried)
  const leftBrowRotate = isError ? "-8" : "0";
  const rightBrowRotate = isError ? "8" : "0";

  // Hand transform for cover / peek
  const handY = isFocusPassword ? "22" : isPeekPassword ? "10" : "0";

  return (
    <svg
      viewBox="0 0 200 200"
      className={[
        SIZE_CLASSES[size],
        `mascot-state-${state}`,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-hidden="true"
      role="img"
      data-testid="auth-mascot"
      data-state={state}
    >
      {/* Ambient glow behind head */}
      <circle
        cx="100"
        cy="95"
        r="78"
        fill="#F59E0B"
        className="opacity-15 transition-opacity duration-500"
        data-testid="mascot-glow"
      />

      {/* Head / helmet shell */}
      <circle
        cx="100"
        cy="95"
        r="70"
        fill="#1E293B"
        stroke="#F59E0B"
        strokeWidth="3"
        className="transition-all duration-500"
        data-testid="mascot-head"
      />

      {/* Visor band across forehead */}
      <path
        d="M 35 95 Q 100 45 165 95"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="4"
        strokeLinecap="round"
        className="transition-all duration-500"
        data-testid="mascot-visor"
      />

      {/* Left eye socket */}
      <g
        className={[
          "mascot-eye mascot-eye-left",
          isFocusPassword || isPeekPassword ? "mascot-eye-hidden" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-testid="mascot-eye-left"
      >
        <ellipse cx="72" cy="82" rx="13" ry="15" fill="#F8FAFC" />
        <circle
          cx="72"
          cy="82"
          r="5"
          fill="#090A0F"
          className="mascot-pupil"
          style={{
            transform: `translateX(${pupilOffset}px)`,
            transition: isFocusEmail
              ? "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
              : "none",
          }}
          data-testid="mascot-pupil-left"
        />
      </g>

      {/* Right eye socket */}
      <g
        className={[
          "mascot-eye mascot-eye-right",
          isFocusPassword || isPeekPassword ? "mascot-eye-hidden" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-testid="mascot-eye-right"
      >
        <ellipse cx="128" cy="82" rx="13" ry="15" fill="#F8FAFC" />
        <circle
          cx="128"
          cy="82"
          r="5"
          fill="#090A0F"
          className="mascot-pupil"
          style={{
            transform: `translateX(${pupilOffset}px)`,
            transition: isFocusEmail
              ? "transform 0.3s cubic-bezier(0.4, 0, 0.2, 1)"
              : "none",
          }}
          data-testid="mascot-pupil-right"
        />
      </g>

      {/* Eyebrows */}
      <g className="mascot-brows">
        <path
          d="M 55 62 Q 72 55 89 62"
          fill="none"
          stroke="#94A3B8"
          strokeWidth="3"
          strokeLinecap="round"
          className="transition-transform duration-500"
          style={{
            transform: `rotate(${leftBrowRotate}deg)`,
            transformOrigin: "72px 55px",
          }}
          data-testid="mascot-brow-left"
        />
        <path
          d="M 111 62 Q 128 55 145 62"
          fill="none"
          stroke="#94A3B8"
          strokeWidth="3"
          strokeLinecap="round"
          className="transition-transform duration-500"
          style={{
            transform: `rotate(${rightBrowRotate}deg)`,
            transformOrigin: "128px 55px",
          }}
          data-testid="mascot-brow-right"
        />
      </g>

      {/* Mouth */}
      <path
        d={mouthPath}
        fill="none"
        stroke={isSuccess ? "#22C55E" : isError ? "#EF4444" : "#F59E0B"}
        strokeWidth="3"
        strokeLinecap="round"
        className="transition-all duration-500"
        style={{
          transform: isError ? "scaleX(-1)" : "none",
        }}
        data-testid="mascot-mouth"
      />

      {/* Cheek blush */}
      <circle
        cx="60"
        cy="100"
        r="8"
        fill="#F59E0B"
        className="opacity-30 transition-opacity duration-500"
        data-testid="mascot-cheek-left"
      />
      <circle
        cx="140"
        cy="100"
        r="8"
        fill="#F59E0B"
        className="opacity-30 transition-opacity duration-500"
        data-testid="mascot-cheek-right"
      />

      {/* Left hand / visor arm (covers left eye in focus-password) */}
      <g
        className="mascot-hand mascot-hand-left"
        style={{
          transform: `translateY(${handY}px)`,
          transition: "transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        data-testid="mascot-hand-left"
      >
        <path
          d="M 40 95 Q 20 110 30 130"
          fill="none"
          stroke="#1E293B"
          strokeWidth="5"
          strokeLinecap="round"
          data-testid="mascot-hand-left-arm"
        />
        <circle
          cx="30"
          cy="130"
          r="6"
          fill="#F59E0B"
          data-testid="mascot-hand-left-wrench"
        />
      </g>

      {/* Right hand / visor arm (covers right eye in focus-password) */}
      <g
        className="mascot-hand mascot-hand-right"
        style={{
          transform: `translateY(${handY}px)`,
          transition: "transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)",
        }}
        data-testid="mascot-hand-right"
      >
        <path
          d="M 160 95 Q 180 110 170 130"
          fill="none"
          stroke="#1E293B"
          strokeWidth="5"
          strokeLinecap="round"
          data-testid="mascot-hand-right-arm"
        />
        <circle
          cx="170"
          cy="130"
          r="6"
          fill="#F59E0B"
          data-testid="mascot-hand-right-wrench"
        />
      </g>

      {/* Wrench detail on chest */}
      <path
        d="M 100 145 L 100 170"
        fill="none"
        stroke="#F59E0B"
        strokeWidth="3"
        strokeLinecap="round"
        data-testid="mascot-wrench"
      />
      <circle
        cx="100"
        cy="145"
        r="4"
        fill="#F59E0B"
        data-testid="mascot-wrench-head"
      />
    </svg>
  );
}

AuthMascot.displayName = "AuthMascot";
