/**
 * Formatters for the route badge.
 *
 * The road route is authoritative when OSRM responds; the straight-line distance
 * is only used for the fallback/direct-line display. Distances are shown in km
 * with one decimal and ETAs are rounded up to whole minutes so the badge never
 * promises less time than the route actually needs.
 */

export type RouteLocale = "en" | "ar";

export interface FormattedDistance {
  value: string;
  unit: string;
}

export interface FormattedEta {
  value: string;
  unit: string;
}

/** Arabic pluralization for minutes: 1 دقيقة, 2+ دقائق. */
function arabicMinutesUnit(minutes: number): string {
  return minutes === 1 ? "دقيقة" : "دقائق";
}

export function formatRouteDistance(meters: number, locale: RouteLocale = "en"): FormattedDistance {
  const safeMeters = Number.isFinite(meters) && meters > 0 ? meters : 0;
  return {
    value: (safeMeters / 1000).toFixed(1),
    unit: locale === "ar" ? "كم" : "km",
  };
}

export function formatRouteEta(seconds: number, locale: RouteLocale = "en"): FormattedEta {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { value: "0", unit: locale === "ar" ? "دقيقة" : "min" };
  }
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return {
    value: String(minutes),
    unit: locale === "ar" ? arabicMinutesUnit(minutes) : "min",
  };
}