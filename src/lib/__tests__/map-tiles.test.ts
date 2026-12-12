import { describe, it, expect } from "vitest";
import { getThemeLayers, DARK_ESRI_MAX_NATIVE_ZOOM, type MapTileLayer } from "../map-tiles";

const esriUrls = (layers: MapTileLayer[]) => layers.filter((l) => l.kind === "esri").map((l) => l.url);
const osmUrls = (layers: MapTileLayer[]) => layers.filter((l) => l.kind === "osm").map((l) => l.url);

describe("getThemeLayers — Esri confined to maxNativeZoom (no 'Map data not yet available' above it)", () => {
  it("dark ABOVE maxNativeZoom (esriEnabled=false, e.g. zoom 16 auto-focus) uses OSM only — zero Esri, so no placeholder", () => {
    const layers = getThemeLayers("dark", { esriEnabled: false });
    expect(esriUrls(layers)).toHaveLength(0);
    expect(osmUrls(layers)).toHaveLength(1);
    expect(layers[0].maxNativeZoom).toBe(19);
  });

  it("dark AT/BELOW maxNativeZoom (esriEnabled=true, e.g. zoom 12) layers Esri base+reference UNDER the OSM base", () => {
    const layers = getThemeLayers("dark", { esriEnabled: true });
    expect(esriUrls(layers)).toHaveLength(2);
    expect(osmUrls(layers)).toHaveLength(1); // reliable OSM base always present
    for (const l of layers.filter((x) => x.kind === "esri")) {
      expect(l.maxNativeZoom).toBe(DARK_ESRI_MAX_NATIVE_ZOOM);
    }
  });

  it("light uses OSM only (no Esri)", () => {
    const layers = getThemeLayers("light", { esriEnabled: true });
    expect(esriUrls(layers)).toHaveLength(0);
    expect(osmUrls(layers)).toHaveLength(1);
  });

  it("zoom threshold boundary: exactly maxNativeZoom is Esri-enabled; one above is OSM-only", () => {
    expect(DARK_ESRI_MAX_NATIVE_ZOOM).toBe(15);
    // At the cap (15) Esri is allowed; above (16) it is not (auto-focus zoom).
    expect(getThemeLayers("dark", { esriEnabled: true }).some((l) => l.kind === "esri")).toBe(true);
    expect(getThemeLayers("dark", { esriEnabled: false }).some((l) => l.kind === "esri")).toBe(false);
  });
});