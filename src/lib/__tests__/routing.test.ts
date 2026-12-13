import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  errorRouteState,
  idleRouteState,
  loadingRouteState,
  readyRouteState,
  routeBetween,
  shouldFetchRoute,
} from "../routing";
import { clearGeoCaches } from "../geo-cache";

beforeEach(() => {
  clearGeoCaches();
});

const from = { lat: 30.06, lng: 31.26 };
const to = { lat: 30.07, lng: 31.27 };

function osrmPayload(coordinates: Array<[number, number]>, distance = 3200, duration = 480) {
  return {
    code: "Ok",
    routes: [{ distance, duration, geometry: { coordinates } }],
  };
}

describe("routeBetween (OSRM)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("converts OSRM [lng, lat] geometry to Leaflet [lat, lng] and exposes distance/ETA", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(osrmPayload([[31.26, 30.06], [31.27, 30.07]])), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await routeBetween(from, to);

    expect(result).not.toBeNull();
    expect(result?.distanceMeters).toBe(3200);
    expect(result?.durationSeconds).toBe(480);
    expect(result?.fallback).toBe(false);
    expect(result?.coordinates).toEqual([
      [30.06, 31.26],
      [30.07, 31.27],
    ]);
  });

  it("requests the driving route endpoint with full geometry", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(osrmPayload([[31.26, 30.06], [31.27, 30.07]])), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await routeBetween(from, to);

    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("/route/v1/driving/");
    expect(url).toContain("31.26,30.06;31.27,30.07");
    expect(url).toContain("geometries=geojson");
  });

  it("returns null for a non-2xx response", async () => {
    fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));

    await expect(routeBetween(from, to)).resolves.toBeNull();
  });

  it("returns null when the route geometry is unusable", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify(osrmPayload([[31.26, 30.06]])), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(routeBetween(from, to)).resolves.toBeNull();
  });

  it("returns null for invalid coordinates without calling the network", async () => {
    await expect(routeBetween({ lat: 999, lng: 31 }, to)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts stale requests and resolves to null instead of applying a stale route", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );

    const pending = routeBetween(from, to, { signal: controller.signal });
    controller.abort();

    await expect(pending).resolves.toBeNull();
  });
});

describe("shouldFetchRoute", () => {
  it("fetches when there is no previous pair", () => {
    expect(shouldFetchRoute(null, { from, to })).toBe(true);
  });

  it("skips sub-300m origin jitter", () => {
    expect(
      shouldFetchRoute({ from: { lat: 30.06, lng: 31.26 }, to }, { from: { lat: 30.0602, lng: 31.2602 }, to }),
    ).toBe(false);
  });

  it("fetches when the origin moves more than 300m", () => {
    expect(
      shouldFetchRoute({ from: { lat: 30.06, lng: 31.26 }, to }, { from: { lat: 30.07, lng: 31.26 }, to }),
    ).toBe(true);
  });

  it("always fetches when the destination changes", () => {
    expect(
      shouldFetchRoute(
        { from, to: { lat: 30.07, lng: 31.27 } },
        { from, to: { lat: 30.08, lng: 31.28 } },
      ),
    ).toBe(true);
  });
});

describe("route state helpers", () => {
  it("starts idle, loading, ready, and error states explicitly", () => {
    expect(idleRouteState()).toEqual({ status: "idle", route: null });
    expect(loadingRouteState()).toEqual({ status: "loading", route: null });
    expect(errorRouteState()).toEqual({ status: "error", route: null });

    const route = { distanceMeters: 1, durationSeconds: 2, coordinates: [[30, 31], [30.1, 31.1]] as [number, number][], fallback: false };
    expect(readyRouteState(route)).toEqual({ status: "ready", route });
  });
});