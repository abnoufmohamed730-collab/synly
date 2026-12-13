import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { MapLibreMap } from "/src/components/MapLibreMap.tsx";
import { useMapLibre } from "/src/components/MapLibreContext.tsx";
import "/src/index.css";

type LogEntry = { event: string; extra?: unknown; t: number };

function Probe() {
  const map = useMapLibre();

  useEffect(() => {
    if (!map) return;
    (window as unknown as { __map?: unknown }).__map = map;
    const log = (event: string, extra?: unknown) => {
      const entry: LogEntry = { event, extra, t: Date.now() };
      const log = (window as unknown as { __mapLog?: LogEntry[] }).__mapLog ?? [];
      log.push(entry);
      (window as unknown as { __mapLog?: LogEntry[] }).__mapLog = log;
      console.log("MAP_EVENT", event, JSON.stringify(extra, null, 2));
    };
    const snapshot = () => ({
      styleUrl: map.getStyle()?.url ?? "",
      styleLoaded: map.isStyleLoaded(),
      loaded: map.loaded(),
      tilesLoaded: map.areTilesLoaded(),
      zoom: map.getZoom(),
      center: map.getCenter(),
      layers: map.getStyle()?.layers?.map((layer) => layer.id) ?? [],
      sources: Object.keys(map.getStyle()?.sources ?? {}),
      canvas: map.getCanvas().width + "x" + map.getCanvas().height,
      canvasCss: map.getCanvas().getBoundingClientRect().width + "x" + map.getCanvas().getBoundingClientRect().height,
    });
    const onLoad = () => log("load", snapshot());
    const onStyleLoad = () => log("style.load", snapshot());
    const onStyleData = () => log("styledata", snapshot());
    const onError = (event: unknown) => {
      const anyEvent = event as { error?: { message?: string; status?: number; url?: string }; message?: string; id?: string; sourceId?: string };
      log("error", {
        message: anyEvent?.error?.message ?? anyEvent?.message ?? String(event),
        status: anyEvent?.error?.status,
        url: anyEvent?.error?.url,
        id: anyEvent?.id,
        sourceId: anyEvent?.sourceId,
        snapshot: snapshot(),
      });
    };
    const onStyleImageMissing = (event: unknown) => {
      const anyEvent = event as { id?: string; url?: string; message?: string };
      log("styleimagemissing", { id: anyEvent?.id, url: anyEvent?.url, message: anyEvent?.message, snapshot: snapshot() });
    };
    const onData = (event: unknown) => {
      const anyEvent = event as { sourceId?: string; isSourceAdded?: boolean; isSourceLoaded?: boolean; tile?: unknown };
      if (anyEvent?.sourceId || anyEvent?.isSourceAdded) log("data", { sourceId: anyEvent.sourceId, isSourceAdded: anyEvent.isSourceAdded, isSourceLoaded: anyEvent.isSourceLoaded, hasTile: Boolean(anyEvent.tile), snapshot: snapshot() });
    };
    const onRender = () => {
      const win = window as unknown as { __renderCount?: number };
      const renderCount = win.__renderCount ?? 0;
      if (renderCount < 5) {
        win.__renderCount = renderCount + 1;
        log("render", snapshot());
      }
    };

    map.on("load", onLoad);
    map.on("style.load", onStyleLoad);
    map.on("styledata", onStyleData);
    map.on("error", onError);
    map.on("styleimagemissing", onStyleImageMissing);
    map.on("data", onData);
    map.on("render", onRender);
    const onIdle = () => log("idle", snapshot());
    map.on("idle", onIdle);
    log("attached", { styleLoaded: map.isStyleLoaded(), loaded: map.loaded(), canvas: snapshot() });
    return () => {
      map.off("load", onLoad);
      map.off("style.load", onStyleLoad);
      map.off("styledata", onStyleData);
      map.off("error", onError);
      map.off("styleimagemissing", onStyleImageMissing);
      map.off("data", onData);
      map.off("render", onRender);
      map.off("idle", onIdle);
      delete (window as unknown as { __map?: unknown }).__map;
    };
  }, [map]);

  return null;
}

createRoot(document.getElementById("root")!).render(
  <div style={{ height: "100vh", width: "100vw" }}>
    <MapLibreMap center={[30.0444, 31.2357]} zoom={16} theme="dark">
      <Probe />
    </MapLibreMap>
  </div>
);
