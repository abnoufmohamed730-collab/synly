/**
 * Minimal 3D-matte service icons for the user dashboard.
 *
 * Static vector artwork with no animation, so prefers-reduced-motion is respected
 * without extra logic. Warm clay/ivory forms, amber accents, and soft slate shading
 * keep the set legible from hero scale down to compact quick-tile scale.
 */
import { useId } from "react";
import type { ReactNode, SVGProps } from "react";

type IconTone = "clay" | "ivory";

interface MatteIds {
  body: string;
  accent: string;
  shadow: string;
}

interface ClayPalette {
  light: string;
  mid: string;
  dark: string;
  accent: string;
  accentDark: string;
}

const CLAY_PALETTE: ClayPalette = {
  light: "#f8e9dc",
  mid: "#e5c8b2",
  dark: "#bd9b83",
  accent: "#fbbf24",
  accentDark: "#d97706",
};

const IVORY_PALETTE: ClayPalette = {
  light: "#ffffff",
  mid: "#e2e8f0",
  dark: "#94a3b8",
  accent: "#fbbf24",
  accentDark: "#d97706",
};

interface ClaySvgProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  ids: MatteIds;
  tone?: IconTone;
  children: ReactNode;
}

function useMatteIds(): MatteIds {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9]/g, "");

  return {
    body: `clay-body-${safeId}`,
    accent: `clay-accent-${safeId}`,
    shadow: `clay-shadow-${safeId}`,
  };
}

function ClaySvg({ ids, tone = "clay", className, children, ...svgProps }: ClaySvgProps) {
  const palette = tone === "ivory" ? IVORY_PALETTE : CLAY_PALETTE;

  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...svgProps}
    >
      <defs>
        <linearGradient id={ids.body} x1="16" y1="10" x2="48" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={palette.light} />
          <stop offset="0.55" stopColor={palette.mid} />
          <stop offset="1" stopColor={palette.dark} />
        </linearGradient>
        <linearGradient id={ids.accent} x1="20" y1="18" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={palette.accent} />
          <stop offset="1" stopColor={palette.accentDark} />
        </linearGradient>
        <filter id={ids.shadow} x="-30%" y="-30%" width="160%" height="170%" colorInterpolationFilters="sRGB">
          <feDropShadow dx="0" dy="1.2" stdDeviation="1.4" floodColor="#000000" floodOpacity="0.4" />
        </filter>
      </defs>
      <g filter={`url(#${ids.shadow})`}>{children}</g>
    </svg>
  );
}

type ServiceIconProps = SVGProps<SVGSVGElement> & { tone?: IconTone };

export function RoadsideAssistanceIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <path d="M10 33h44a6 6 0 0 1 6 6v5a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6v-5a6 6 0 0 1 6-6Z" fill={`url(#${ids.body})`} />
      <path d="M23 33v-8a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v8" fill={`url(#${ids.body})`} />
      <path d="M26 28v-5a4 4 0 0 1 4-4h7a4 4 0 0 1 4 4v5" fill="#0f172a" fillOpacity="0.55" />
      <path d="M38 28v-3h4v3" fill="#0f172a" fillOpacity="0.35" />
      <rect x="33" y="18" width="2" height="4" fill={`url(#${ids.body})`} />
      <rect x="29" y="13" width="10" height="5" rx="2.5" fill={`url(#${ids.accent})`} />
      <rect x="31" y="14" width="4" height="2" rx="1" fill="#ffffff" fillOpacity="0.65" />
      <circle cx="20" cy="46" r="7.5" fill="#0f172a" />
      <circle cx="44" cy="46" r="7.5" fill="#0f172a" />
      <circle cx="20" cy="46" r="3" fill="#f8fafc" fillOpacity="0.9" />
      <circle cx="44" cy="46" r="3" fill="#f8fafc" fillOpacity="0.9" />
      <path d="M25 24h12" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="2" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function SparePartsIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <rect x="15" y="27" width="34" height="23" rx="4" fill={`url(#${ids.body})`} />
      <path d="M15 27h10l8-10h24l-8 10H15Z" fill={`url(#${ids.body})`} />
      <path d="M25 20h24l-6 8H25Z" fill="#0f172a" fillOpacity="0.55" />
      <rect x="24" y="19" width="26" height="4" rx="2" fill={`url(#${ids.body})`} />
      <path d="M49 27l8-10v23l-8-10Z" fill="#000000" fillOpacity="0.18" />
      <path d="M32 31l6 2.5v6l-6 2.5-6-2.5v-6l6-2.5Z" fill={`url(#${ids.accent})`} />
      <path d="M30 37h4" stroke="#0f172a" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M28 33.5h8" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M52 22l1.6 3.4 3.4 1.6-3.4 1.6L52 32l-1.6-3.4-3.4-1.6 3.4-1.6L52 22Z" fill={`url(#${ids.accent})`} fillOpacity="0.9" />
    </ClaySvg>
  );
}

export function DiagnosticsIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <circle cx="32" cy="35" r="16" fill={`url(#${ids.body})`} />
      <circle cx="32" cy="35" r="11.5" fill="#0f172a" fillOpacity="0.62" />
      <path d="M32 21v-3M21 30l-2.5-1M43 30l2.5-1" stroke="#f8fafc" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M32 35L43 25" stroke={`url(#${ids.accent})`} strokeWidth="3.2" strokeLinecap="round" />
      <circle cx="32" cy="35" r="3" fill={`url(#${ids.accent})`} />
      <path d="M18 49c3-3 6-3 9 0s6 3 9 0 6-3 9 0" fill="none" stroke={`url(#${ids.accent})`} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
      <path d="M20 24a13 13 0 0 1 17-7" fill="none" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function TowingIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <rect x="9" y="27" width="20" height="18" rx="4" fill={`url(#${ids.body})`} />
      <rect x="13" y="31" width="11" height="8" rx="2" fill="#0f172a" fillOpacity="0.6" />
      <circle cx="15" cy="34" r="1.8" fill={`url(#${ids.accent})`} />
      <rect x="25" y="36" width="29" height="6" rx="2.5" fill={`url(#${ids.body})`} />
      <rect x="25" y="34" width="29" height="3" rx="1.5" fill="#000000" fillOpacity="0.18" />
      <rect x="31" y="27" width="15" height="9" rx="3" fill={`url(#${ids.body})`} fillOpacity="0.9" />
      <rect x="34" y="29" width="9" height="4" rx="1.5" fill="#0f172a" fillOpacity="0.45" />
      <circle cx="18" cy="47" r="5.5" fill="#0f172a" />
      <circle cx="46" cy="47" r="5.5" fill="#0f172a" />
      <circle cx="18" cy="47" r="2" fill="#f8fafc" fillOpacity="0.9" />
      <circle cx="46" cy="47" r="2" fill="#f8fafc" fillOpacity="0.9" />
      <path d="M54 39h4" stroke={`url(#${ids.body})`} strokeWidth="3" strokeLinecap="round" />
      <circle cx="59" cy="39" r="2.2" fill={`url(#${ids.accent})`} />
      <path d="M13 30h9" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="1.8" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function BatteryIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <rect x="14" y="18" width="36" height="30" rx="7" fill={`url(#${ids.body})`} />
      <rect x="26" y="11" width="12" height="8" rx="2.5" fill={`url(#${ids.body})`} />
      <rect x="19" y="23" width="4" height="18" rx="2" fill="#ffffff" fillOpacity="0.28" />
      <path d="M34 20 24 36h6l-2 12 12-18h-6l2-6Z" fill={`url(#${ids.accent})`} />
      <path d="M32 24l-4 8h4l-1 4" fill="none" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </ClaySvg>
  );
}

export function TireChangeIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <circle cx="32" cy="33" r="19" fill={`url(#${ids.body})`} />
      <circle cx="32" cy="33" r="11" fill="#0f172a" fillOpacity="0.72" />
      <circle cx="32" cy="24" r="1.8" fill={`url(#${ids.accent})`} />
      <circle cx="41" cy="28.5" r="1.8" fill={`url(#${ids.accent})`} />
      <circle cx="38" cy="39" r="1.8" fill={`url(#${ids.accent})`} />
      <circle cx="26" cy="39" r="1.8" fill={`url(#${ids.accent})`} />
      <circle cx="23" cy="28.5" r="1.8" fill={`url(#${ids.accent})`} />
      <circle cx="32" cy="33" r="5" fill={`url(#${ids.accent})`} />
      <circle cx="32" cy="33" r="1.8" fill="#0f172a" fillOpacity="0.7" />
      <path d="M19 22a15 15 0 0 1 19-7" fill="none" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2.2" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function FuelDeliveryIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <rect x="15" y="20" width="25" height="29" rx="7" fill={`url(#${ids.body})`} />
      <path d="M24 20v-7h14v7" fill={`url(#${ids.body})`} />
      <rect x="20" y="27" width="15" height="10" rx="2.5" fill="#0f172a" fillOpacity="0.62" />
      <path d="M23 33h9" stroke={`url(#${ids.accent})`} strokeWidth="2" strokeLinecap="round" />
      <rect x="39" y="33" width="9" height="6" rx="2" fill={`url(#${ids.body})`} />
      <path d="M47 31v12" stroke={`url(#${ids.body})`} strokeWidth="4" strokeLinecap="round" />
      <path d="M50 29v16" stroke={`url(#${ids.accent})`} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M20 24h10" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function LockoutIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <path d="M24 31V24a8 8 0 0 1 16 0v7" fill="none" stroke={`url(#${ids.body})`} strokeWidth="5.5" strokeLinecap="round" />
      <rect x="19" y="29" width="26" height="22" rx="6" fill={`url(#${ids.body})`} />
      <circle cx="32" cy="36" r="3.2" fill="#0f172a" fillOpacity="0.85" />
      <rect x="30.6" y="38" width="2.8" height="8" rx="1.4" fill="#0f172a" fillOpacity="0.85" />
      <path d="M24 33h10" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
    </ClaySvg>
  );
}

export function MechanicalIcon({ className, tone = "clay", ...props }: ServiceIconProps) {
  const ids = useMatteIds();

  return (
    <ClaySvg ids={ids} tone={tone} className={className} {...props}>
      <g transform="rotate(-45 32 32)">
        <rect x="29" y="22" width="6" height="28" rx="3" fill={`url(#${ids.body})`} />
        <circle cx="32" cy="16" r="10.5" fill={`url(#${ids.body})`} />
        <circle cx="32" cy="16" r="5" fill="#0f172a" fillOpacity="0.8" />
        <path d="M25 12a8 8 0 0 1 11-4" fill="none" stroke="#ffffff" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
      </g>
    </ClaySvg>
  );
}