import { useCallback, useEffect, useState } from "react";
import {
  isLocationFresh,
  queryGeolocationPermission,
  readStoredLocationState,
  requestLocation as requestLocationWithPermission,
  writeStoredLocationState,
  type GeolocationPermissionState,
  type LocationCoords,
  type LocationRequestResult,
} from "../lib/location";

type Permission = GeolocationPermissionState;
type Status = "idle" | "loading" | "granted" | "denied" | "error";

export interface UseGeolocationResult {
  hydrated: boolean;
  position: LocationCoords | null;
  permission: Permission;
  status: Status;
  tracking: boolean;
  dismissed: boolean;
  isStale: boolean;
  setTracking: (tracking: boolean) => void;
  requestLocation: (options?: { allowPrompt?: boolean }) => Promise<LocationRequestResult>;
  dismissLocation: () => void;
}

export function useGeolocation(): UseGeolocationResult {
  const [hydrated, setHydrated] = useState(false);
  const [position, setPosition] = useState<LocationCoords | null>(null);
  const [permission, setPermission] = useState<Permission>("prompt");
  const [status, setStatus] = useState<Status>("idle");
  const [tracking, setTracking] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [isStale, setIsStale] = useState(false);

  useEffect(() => {
    let active = true;

    async function hydrate() {
      const stored = readStoredLocationState();
      const permissionState = await queryGeolocationPermission();
      if (!active) return;

      const effectivePermission: Permission = permissionState === "unsupported"
        ? (stored.permission === "granted" || stored.permission === "denied" ? stored.permission : "prompt")
        : permissionState;

      setPermission(effectivePermission);
      setDismissed(stored.dismissed);

      try {
        if (effectivePermission === "denied") {
          setPosition(null);
          setStatus("denied");
          setIsStale(false);
        } else if (effectivePermission === "granted") {
          const cached = stored.position;
          if (cached && isLocationFresh(cached)) {
            setPosition(cached);
            setStatus("granted");
            setIsStale(false);
          } else {
            setStatus("loading");
            const result = await requestLocationWithPermission({ allowPrompt: false });
            if (!active) return;
            if (result.status === "granted" && result.position) {
              setPosition(result.position);
              setStatus("granted");
              setIsStale(false);
            } else if (cached) {
              setPosition(cached);
              setStatus("granted");
              setIsStale(true);
            } else {
              setStatus("error");
              setIsStale(false);
            }
          }
        } else if (effectivePermission === "prompt") {
          setPosition(null);
          setStatus("idle");
          setIsStale(false);
        } else {
          // Permissions API unavailable: fall back to the last persisted preference.
          if (stored.permission === "granted" && stored.position && isLocationFresh(stored.position)) {
            setPosition(stored.position);
            setPermission("granted");
            setStatus("granted");
            setIsStale(false);
          } else if (stored.permission === "denied") {
            setPermission("denied");
            setPosition(null);
            setStatus("denied");
            setIsStale(false);
          } else {
            setPermission("prompt");
            setPosition(null);
            setStatus("idle");
            setIsStale(false);
          }
        }

        if (active) setHydrated(true);
      } catch {
        if (active) {
          setStatus("error");
          setHydrated(true);
        }
      }
    }

    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const request = useCallback(async (options?: { allowPrompt?: boolean }) => {
    const result = await requestLocationWithPermission({ allowPrompt: options?.allowPrompt ?? true });

    if (result.status === "granted" && result.position) {
      setPosition(result.position);
      setPermission("granted");
      setStatus("granted");
      setDismissed(false);
      setIsStale(false);
    } else if (result.status === "denied") {
      setPermission("denied");
      setStatus("denied");
      setPosition(null);
      setIsStale(false);
    } else if (result.status === "prompt") {
      setPermission("prompt");
      setStatus("idle");
    } else if (result.status === "unsupported") {
      setPermission("unsupported");
      setStatus("error");
    } else {
      // Keep the last known position when a refresh fails, but surface the error.
      setStatus("error");
    }

    return result;
  }, []);

  const dismissLocation = useCallback(() => {
    setDismissed(true);
    writeStoredLocationState({ dismissed: true });
  }, []);

  useEffect(() => {
    if (!tracking) return;

    if (permission !== "granted") {
      setTracking(false);
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setPermission("denied");
      setStatus("denied");
      setTracking(false);
      return;
    }

    setStatus("granted");

    const id = navigator.geolocation.watchPosition(
      (coords) => {
        setPosition({
          lat: coords.coords.latitude,
          lng: coords.coords.longitude,
          accuracy: coords.coords.accuracy,
          heading: coords.coords.heading ?? undefined,
          speed: coords.coords.speed ?? undefined,
        });
        setIsStale(false);
        setStatus("granted");
      },
      (error) => {
        if ((error as { code?: number }).code === 1) {
          setPermission("denied");
          setStatus("denied");
          setTracking(false);
          writeStoredLocationState({ permission: "denied" });
          return;
        }
        setStatus("error");
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    );

    return () => {
      navigator.geolocation?.clearWatch(id);
    };
  }, [tracking, permission]);

  return {
    hydrated,
    position,
    permission,
    status,
    tracking,
    dismissed,
    isStale,
    setTracking,
    requestLocation: request,
    dismissLocation,
  };
}