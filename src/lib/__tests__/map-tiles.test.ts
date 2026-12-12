import { describe, it, expect } from "vitest";
import {
  MAP_STYLE_DARK_URL,
  MAP_STYLE_LIGHT_URL,
  getMapStyleUrl,
} from "../map-tiles";

describe("Map styles — keyless CARTO vector styles", () => {
  it("light uses Positron and dark uses Dark Matter", () => {
    expect(getMapStyleUrl("light")).toBe(MAP_STYLE_LIGHT_URL);
    expect(getMapStyleUrl("dark")).toBe(MAP_STYLE_DARK_URL);
    expect(MAP_STYLE_LIGHT_URL).toContain("positron-gl-style/style.json");
    expect(MAP_STYLE_DARK_URL).toContain("dark-matter-gl-style/style.json");
  });

  it("never points at raster Esri/OSM tile endpoints", () => {
    for (const theme of ["light", "dark"] as const) {
      const url = getMapStyleUrl(theme);
      expect(url).toContain("basemaps.cartocdn.com/gl/");
      expect(url).not.toContain("tile.openstreetmap.org");
      expect(url).not.toContain("World_Dark_Gray");
    }
  });
});
