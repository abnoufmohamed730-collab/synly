import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOCATION_CACHE_TTL_MS,
  isLocationFresh,
  queryGeolocationPermission,
  readStoredLocationState,
  requestLocation,
  writeStoredLocationState,
} from "../location";

class MemoryStorage implements Storage {
  private values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return Array.from(this.values.keys())[index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function createGeolocationMock() {
  const getCurrentPosition = vi.fn();
  return { getCurrentPosition };
}

type PositionCallback = (position: {
  coords: { latitude: number; longitude: number; accuracy: number; heading?: number | null; speed?: number | null };
}) => void;

type ErrorCallback = (error: { code: number }) => void;

function createPermissionsMock(state: "granted" | "denied" | "prompt" | "unsupported") {
  return {
    query: vi.fn().mockResolvedValue(
      state === "unsupported"
        ? Promise.reject(new TypeError("Unsupported permission"))
        : { state },
    ),
  };
}

describe("location persistence", () => {
  const storage = new MemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal("window", { localStorage: storage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("persists and reads back granted location state", () => {
    const timestamp = 1_700_000_000_000;
    writeStoredLocationState({
      position: { lat: 30.0444, lng: 31.2357, accuracy: 25, timestamp },
      permission: "granted",
      dismissed: false,
    });

    expect(readStoredLocationState()).toEqual({
      version: 1,
      position: { lat: 30.0444, lng: 31.2357, accuracy: 25, timestamp },
      permission: "granted",
      dismissed: false,
      updatedAt: expect.any(Number),
    });
  });

  it("falls back safely for invalid stored data", () => {
    storage.setItem("synly:location:v1", "{not json");
    expect(readStoredLocationState()).toEqual({
      version: 1,
      position: null,
      permission: "prompt",
      dismissed: false,
      updatedAt: 0,
    });

    storage.setItem("synly:location:v1", JSON.stringify({
      version: 1,
      position: { lat: 999, lng: 0, timestamp: Date.now() },
      permission: "granted",
      dismissed: false,
      updatedAt: Date.now(),
    }));
    expect(readStoredLocationState().position).toBeNull();
  });

  it("treats cached locations as fresh or stale using their timestamp", () => {
    const now = 1_700_000_000_000;
    expect(isLocationFresh({ lat: 30, lng: 31, timestamp: now - 1000 }, now)).toBe(true);
    expect(isLocationFresh({ lat: 30, lng: 31, timestamp: now - LOCATION_CACHE_TTL_MS - 1 }, now)).toBe(false);
    expect(isLocationFresh(null, now)).toBe(false);
  });
});

describe("location permission requests", () => {
  const storage = new MemoryStorage();
  let geolocation: ReturnType<typeof createGeolocationMock>;
  let permissions: ReturnType<typeof createPermissionsMock>;

  beforeEach(() => {
    storage.clear();
    geolocation = createGeolocationMock();
    permissions = createPermissionsMock("prompt");
    vi.stubGlobal("window", { localStorage: storage });
    vi.stubGlobal("navigator", {
      permissions,
      geolocation: {
        getCurrentPosition: geolocation.getCurrentPosition,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not call geolocation when permission is denied", async () => {
    permissions.query.mockResolvedValue({ state: "denied" });

    const result = await requestLocation({ allowPrompt: true });

    expect(result.status).toBe("denied");
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
    expect(readStoredLocationState().permission).toBe("denied");
  });

  it("does not call geolocation when permission is prompt and prompting is not allowed", async () => {
    const result = await requestLocation({ allowPrompt: false });

    expect(result.status).toBe("prompt");
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("resolves and persists a granted position when the user allows", async () => {
    geolocation.getCurrentPosition.mockImplementation((success: PositionCallback) => {
      success({
        coords: { latitude: 30.0444, longitude: 31.2357, accuracy: 12, heading: 90, speed: 1.5 },
      });
    });

    const result = await requestLocation({ allowPrompt: true });

    expect(result.status).toBe("granted");
    expect(result.position).toMatchObject({ lat: 30.0444, lng: 31.2357, accuracy: 12 });
    expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);

    const stored = readStoredLocationState();
    expect(stored.permission).toBe("granted");
    expect(stored.position).toMatchObject({ lat: 30.0444, lng: 31.2357, accuracy: 12 });
    expect(Date.now() - (stored.position?.timestamp ?? 0)).toBeLessThan(1000);
  });

  it("maps permission denial from the geolocation error", async () => {
    permissions.query.mockResolvedValue({ state: "granted" });
    geolocation.getCurrentPosition.mockImplementation((_success: PositionCallback, error: ErrorCallback) => {
      error({ code: 1 });
    });

    const result = await requestLocation({ allowPrompt: true });

    expect(result.status).toBe("denied");
    expect(readStoredLocationState().permission).toBe("denied");
  });

  it("shares one in-flight geolocation request", async () => {
    geolocation.getCurrentPosition.mockImplementation((success: PositionCallback) => {
      success({ coords: { latitude: 30.0, longitude: 31.0, accuracy: 5 } });
    });

    const [first, second] = await Promise.all([
      requestLocation({ allowPrompt: true }),
      requestLocation({ allowPrompt: true }),
    ]);

    expect(geolocation.getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(first.status).toBe("granted");
    expect(second.status).toBe("granted");
  });

  it("returns unsupported when the Permissions API is unavailable and prompting is not allowed", async () => {
    vi.stubGlobal("navigator", {
      permissions: undefined,
      geolocation: { getCurrentPosition: geolocation.getCurrentPosition },
    });

    const result = await requestLocation({ allowPrompt: false });

    expect(result.status).toBe("unsupported");
    expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });
});

describe("queryGeolocationPermission", () => {
  beforeEach(() => {
    vi.stubGlobal("navigator", {
      permissions: createPermissionsMock("granted"),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the browser permission state", async () => {
    await expect(queryGeolocationPermission()).resolves.toBe("granted");
  });

  it("returns unsupported when the query throws", async () => {
    vi.stubGlobal("navigator", {
      permissions: createPermissionsMock("unsupported"),
    });

    await expect(queryGeolocationPermission()).resolves.toBe("unsupported");
  });
});