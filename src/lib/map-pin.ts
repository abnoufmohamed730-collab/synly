export type PinPhase = "idle" | "lifting" | "dropping";

/** How long the gentle drop animation takes after the map settles. */
export const PIN_DROP_MS = 240;

/**
 * Motion classes for the fixed center pin.
 *
 * - lifting: the user starts dragging/zooming, so the pin floats a little and
 *   gains a stronger blue glow to read as "active".
 * - dropping: the map settled; the pin eases back down with a small overshoot
 *   before the idle class restores translateY(0).
 *
 * The component owns the phase transitions; these are pure class strings so
 * they can be unit-tested without mounting a map library.
 */
export function getPinMotionClasses(phase: PinPhase): string {
  switch (phase) {
    case "lifting":
      return "-translate-y-3 scale-105 shadow-lg shadow-blue-500/60";
    case "dropping":
      return "-translate-y-1 scale-[1.01] shadow-md shadow-blue-400/40";
    case "idle":
    default:
      return "translate-y-0 scale-100 shadow-md shadow-slate-900/20";
  }
}