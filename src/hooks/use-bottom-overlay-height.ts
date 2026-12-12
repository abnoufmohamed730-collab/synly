import { useLayoutEffect, useState, type RefObject } from "react";

export interface BottomOverlayHeightOptions {
  /** Height of the visible pill/handle when the overlay is collapsed. */
  collapsedHeight?: number;
  /** Handle/padding added to the measured card when expanded. */
  expandedOffset?: number;
}

/**
 * Measures a bottom-anchored overlay so `fitBounds` can reserve its visible
 * space. When collapsed, only the handle/pill is visible; the card content is
 * translated off-screen, so the collapsed height is used instead of measuring
 * the full (hidden) card.
 */
export function useBottomOverlayHeight(
  ref: RefObject<HTMLElement | null>,
  expanded: boolean,
  options: BottomOverlayHeightOptions = {},
): number {
  const { collapsedHeight = 88, expandedOffset = 64 } = options;
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const update = () => {
      setHeight(expanded ? element.offsetHeight + expandedOffset : collapsedHeight);
    };

    update();
    if (typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, expanded, collapsedHeight, expandedOffset]);

  return height;
}