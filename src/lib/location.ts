export type GeolocationPermissionState = "granted" | "denied" | "prompt" | "unsupported";

export interface LocationCoords {
  lat: number;
  lng: number;
  accuracy?: number;
  heading?: number;
  speed?: number;
}

export interface StoredPosition extends LocationCoords {
  timestamp: number;
}

export interface StoredLocationState {
  version: 1;
  position: StoredPosition | null;
  permission: GeolocationPermissionState;
  dismissed: boolean;
  updatedAt: number;
}

export type LocationRequestStatus =
  | "granted"
  | "denied"
  | "prompt"
  | "unsupported"
  | "unavailable"
  | "timeout";

export interface LocationRequestResult {
  status: LocationRequestStatus;
  position?: LocationCoords;
  permission: GeolocationPermissionState;
}

export interface LocationRequestOptions {
  allowPrompt: boolean;
  enableHighAccuracy?: boolean;
  timeout?: number;
  maximumAge?: number;
}

export const LOCATION_STORAGE_KEY="synly:location:v1";
export const LOCATION_CACHE_TTL_MS = 10 * 60 * 1000;
export const LOCATION_ZOOM = 16;

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    const storage = window.localStorage;
    const probe="__synly_location_probe__";
    storage.setItem(probe, "1");
    storage.removeItem(probe);
    return storage;
  } catch {
    return null;
  }
}

function isValidPermission(value: unknown): value is GeolocationPermissionState {
  return value === "granted" || value === "denied" || value === "prompt" || value === "unsupported";
}

function parsePosition(value: unknown): StoredPosition | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<StoredPosition>;
  const { lat, lng, timestamp, accuracy, heading, speed } = candidate;
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
  if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp <= 0) return null;
  const next: StoredPosition = { lat, lng, timestamp };
  if (typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy >= 0) next.accuracy = accuracy;
  if (typeof heading === "number" && Number.isFinite(heading)) next.heading = heading;
  if (typeof speed === "number" && Number.isFinite(speed) && speed >= 0) next.speed = speed;
  return next;
}

export function readStoredLocationState(): StoredLocationState {
  const fallback: StoredLocationState = {
    version: 1,
    position: null,
    permission: "prompt",
    dismissed: false,
    updatedAt: 0,
  };

  try {
    const raw = getStorage()?.getItem(LOCATION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredLocationState> | null;
    if (!parsed || typeof parsed !== "object") return fallback;
    return {
      version: 1,
      position: parsePosition(parsed.position),
      permission: isValidPermission(parsed.permission) ? parsed.permission : "prompt",
      dismissed: parsed.dismissed === true,
      updatedAt: typeof parsed.updatedAt === "number" && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : (parsePosition(parsed.position)?.timestamp ?? 0),
    };
  } catch {
    return fallback;
  }
}

export function writeStoredLocationState(
  patch: Partial<Omit<StoredLocationState, "version">> & { position?: StoredPosition | null },
): StoredLocationState {
  const current = readStoredLocationState();
  const next: StoredLocationState = {
    version: 1,
    position: patch.position !== undefined ? patch.position : current.position,
    permission: patch.permission ?? current.permission,
    dismissed: patch.dismissed ?? current.dismissed,
    updatedAt: patch.updatedAt ?? Date.now(),
  };

  try {
    getStorage()?.setItem(LOCATION_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private mode/full storage must not break location discovery.
  }

  return next;
}

export function clearStoredLocation(): void {
  try {
    getStorage()?.removeItem(LOCATION_STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}

export function isLocationFresh(position: StoredPosition | null, now: number = Date.now()): boolean {
  if (!position) return false;
  return now - position.timestamp <= LOCATION_CACHE_TTL_MS;
}

export async function queryGeolocationPermission(): Promise<GeolocationPermissionState> {
  if (typeof navigator === "undefined") return "unsupported";
  const permissions = navigator.permissions;
  if (!permissions?.query) return "unsupported";

  try {
    const status = await permissions.query({ name: "geolocation" });
    if (status.state === "granted" || status.state === "denied" || status.state === "prompt") {
      return status.state;
    }
    return "prompt";
  } catch {
    return "unsupported";
  }
}

export function getCurrentPosition(options?: PositionOptions): Promise<LocationCoords> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(Object.assign(new Error("Geolocation is not available"), { code: 0 }));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          heading: position.coords.heading ?? undefined,
          speed: position.coords.speed ?? undefined,
        });
      },
      reject,
      options,
    );
  });
}

let inflight: Promise<LocationRequestResult> | null = null;

export function requestLocation(options: LocationRequestOptions): Promise<LocationRequestResult> {
  if (inflight) return inflight;

  inflight = (async () => {
    const permission = await queryGeolocationPermission();

    if (permission === "denied") {
      writeStoredLocationState({ permission: "denied" });
      return { status: "denied", permission };
    }

    if (permission === "prompt" && !options.allowPrompt) {
      return { status: "prompt", permission };
    }

    if (permission === "unsupported" && !options.allowPrompt) {
      return { status: "unsupported", permission };
    }

    try {
      const position = await getCurrentPosition({
        enableHighAccuracy: options.enableHighAccuracy ?? true,
        timeout: options.timeout ?? 10_000,
        maximumAge: options.maximumAge ?? 30_000,
      });

      writeStoredLocationState({
        position: { ...position, timestamp: Date.now() },
        permission: "granted",
        dismissed: false,
      });

      return { status: "granted", position, permission: "granted" };
    } catch (error) {
      const code = (error as { code?: number }).code;

      if (code === 1) {
        writeStoredLocationState({ permission: "denied" });
        return { status: "denied", permission: "denied" };
      }

      const nextPermission = await queryGeolocationPermission().catch(() => permission);
      if (code === 3) return { status: "timeout", permission: nextPermission };
      return { status: "unavailable", permission: nextPermission };
    }
  })();

  void inflight.finally(() => {
    inflight = null;
  });

  return inflight;
}