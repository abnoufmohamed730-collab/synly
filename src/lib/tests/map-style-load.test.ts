import { describe, expect, it, vi } from "vitest";
import type { Map as MLMap } from "maplibre-gl";
import { whenMapStyleReady } from "../../components/MapLibreContext";

interface FakeMap {
  isStyleLoaded(): boolean;
  on(event: string, callback: () => void): void;
  off(event: string, callback: () => void): void;
  emit(event: string): void;
}

function createFakeMap(styleLoaded: boolean): FakeMap {
  const listeners = new Map<string, Set<() => void>>();
  let loaded = styleLoaded;
  return {
    isStyleLoaded: () => loaded,
    on: (event, callback) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)?.add(callback);
    },
    off: (event, callback) => {
      listeners.get(event)?.delete(callback);
    },
    emit: (event) => {
      if (event === "style.load") loaded = true;
      listeners.get(event)?.forEach((callback) => callback());
    },
  };
}

describe("whenMapStyleReady", () => {
  it("applies immediately when the style is already loaded", () => {
    const map = createFakeMap(true);
    const apply = vi.fn();

    const off = whenMapStyleReady(map as unknown as MLMap, apply);

    expect(apply).toHaveBeenCalledTimes(1);
    off();
  });

  it("waits for style.load when the style is not ready yet", () => {
    const map = createFakeMap(false);
    const apply = vi.fn();

    const off = whenMapStyleReady(map as unknown as MLMap, apply);
    expect(apply).not.toHaveBeenCalled();

    map.emit("style.load");
    expect(apply).toHaveBeenCalledTimes(1);
    off();
  });

  it("stops applying after unsubscribe", () => {
    const map = createFakeMap(false);
    const apply = vi.fn();

    const off = whenMapStyleReady(map as unknown as MLMap, apply);
    off();
    map.emit("style.load");

    expect(apply).not.toHaveBeenCalled();
  });
});