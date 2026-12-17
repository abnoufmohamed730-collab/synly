import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface CspHeader {
  key?: string;
  value?: string;
}
interface VercelEntry {
  source?: string;
  headers?: CspHeader[];
}
interface VercelConfig {
  headers?: VercelEntry[];
}

/** Extracts the connect-src directive tokens from the global CSP header. */
function loadConnectSrcTokens(): string[] {
  const raw = readFileSync(new URL("../../../vercel.json", import.meta.url), "utf8");
  const config = JSON.parse(raw) as VercelConfig;
  const policy = config.headers
    ?.find((entry) => entry.source === "/(.*)")
    ?.headers?.find((header) => header.key === "Content-Security-Policy")?.value;
  if (!policy) throw new Error("Content-Security-Policy header not found in vercel.json");
  const connectSrc = policy
    .split(";")
    .map((directive) => directive.trim())
    .find((directive) => directive.startsWith("connect-src"));
  if (!connectSrc) throw new Error("connect-src directive not found in CSP");
  return connectSrc.slice("connect-src".length).trim().split(/\s+/).filter(Boolean);
}

describe("vercel.json CSP connect-src (geo fallback + Sentry ingest)", () => {
  it("allows the Cloudflare edge wildcard", () => {
    expect(loadConnectSrcTokens()).toContain("https://*.workers.dev");
  });

  it("allows direct OSRM and Nominatim fallback hosts", () => {
    const tokens = loadConnectSrcTokens();
    expect(tokens).toContain("https://router.project-osrm.org");
    expect(tokens).toContain("https://nominatim.openstreetmap.org");
  });

  it("allows Sentry ingest endpoints for client error monitoring", () => {
    const tokens = loadConnectSrcTokens();
    expect(tokens).toContain("https://*.ingest.sentry.io");
    expect(tokens).toContain("https://*.ingest.us.sentry.io");
    expect(tokens).toContain("https://*.ingest.de.sentry.io");
  });

  it("keeps Carto, Supabase, and existing CSP hosts intact", () => {
    const tokens = loadConnectSrcTokens();
    expect(tokens).toContain("https://*.supabase.co");
    expect(tokens).toContain("wss://*.supabase.co");
    expect(tokens).toContain("https://basemaps.cartocdn.com");
    expect(tokens).toContain("https://tiles.basemaps.cartocdn.com");
    expect(tokens).toContain("https://*.cartocdn.com");
  });
});