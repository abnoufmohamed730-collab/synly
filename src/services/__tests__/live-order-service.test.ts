import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseMock } from "./helpers/mock-supabase";

vi.mock("../../integrations/supabase/client", async () => {
  const { supabaseMock } = await import("./helpers/mock-supabase");
  return { supabase: supabaseMock };
});

import { fetchLiveTimeline, toLiveTrackingErrorMessage } from "../live-order-service";

beforeEach(() => {
  supabaseMock.reset();
});

const ownRequest = {
  id: "r1",
  customer_id: "u1",
  assigned_center_id: "c1",
  status: "in_progress",
};

const streamTables = [
  "request_offers",
  "live_order_updates",
  "order_messages",
  "request_status_events",
  "order_verification_codes",
  "order_ratings",
];

describe("fetchLiveTimeline authorization", () => {
  it("rejects a non-participant before fetching any timeline data", async () => {
    supabaseMock.setUser({ id: "u2" });
    // The mock has no RLS, so the request is visible, but u2 is neither the
    // customer, nor the center owner, nor an admin.
    supabaseMock.setRead("service_requests", ownRequest);
    supabaseMock.setRead("service_centers", { id: "c1", owner_id: "someone-else" });
    supabaseMock.setRead("profiles", { role: "user" });

    await expect(fetchLiveTimeline("service_request", "r1")).rejects.toThrow(/Forbidden/i);

    const queriedTables = new Set(supabaseMock.queries.map((q) => q.table));
    for (const table of streamTables) {
      expect(queriedTables.has(table)).toBe(false);
    }
  });

  it("rejects an unauthenticated caller", async () => {
    supabaseMock.setUser(null);
    await expect(fetchLiveTimeline("service_request", "r1")).rejects.toThrow(/Unauthorized/i);
  });

  it("allows the customer to load their own timeline", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("service_requests", ownRequest);

    const timeline = await fetchLiveTimeline("service_request", "r1");

    expect(timeline).not.toBeNull();
    expect(timeline?.request?.id).toBe("r1");
    expect(timeline?.request?.customer_id).toBe("u1");
  });

  it("allows the service center owner to load the timeline", async () => {
    supabaseMock.setUser({ id: "owner1" });
    supabaseMock.setRead("service_requests", ownRequest);
    supabaseMock.setRead("service_centers", { id: "c1", owner_id: "owner1" });
    supabaseMock.setRead("profiles", { role: "vendor" });

    const timeline = await fetchLiveTimeline("service_request", "r1");

    expect(timeline).not.toBeNull();
    expect(timeline?.request?.id).toBe("r1");
  });

  it("allows an admin to load any timeline", async () => {
    supabaseMock.setUser({ id: "admin1" });
    supabaseMock.setRead("service_requests", ownRequest);
    supabaseMock.setRead("service_centers", { id: "c1", owner_id: "someone-else" });
    supabaseMock.setRead("profiles", { role: "admin" });

    const timeline = await fetchLiveTimeline("service_request", "r1");

    expect(timeline).not.toBeNull();
    expect(timeline?.request?.id).toBe("r1");
  });
});

describe("toLiveTrackingErrorMessage", () => {
  const t = (key: string) => `[${key}]`;

  it("maps a locked PIN attempt to the localized lock message", () => {
    expect(toLiveTrackingErrorMessage(new Error("Too many incorrect attempts. Please wait before trying again."), t)).toBe("[tracking.pinLocked]");
  });

  it("maps an expired/no-active code to the localized expired message", () => {
    expect(toLiveTrackingErrorMessage(new Error("Verification code expired"), t)).toBe("[tracking.pinExpired]");
    expect(toLiveTrackingErrorMessage(new Error("No active verification code"), t)).toBe("[tracking.pinExpired]");
  });

  it("maps an invalid PIN to the localized invalid-pin message", () => {
    expect(toLiveTrackingErrorMessage(new Error("Invalid verification code"), t)).toBe("[tracking.invalidPin]");
  });

  it("maps telemetry validation errors to the localized telemetry message", () => {
    expect(toLiveTrackingErrorMessage(new Error("Invalid telemetry: heading must be between 0 and 359"), t)).toBe("[tracking.invalidTelemetry]");
    expect(toLiveTrackingErrorMessage(new Error("Invalid telemetry: speed must be non-negative"), t)).toBe("[tracking.invalidTelemetry]");
    expect(toLiveTrackingErrorMessage(new Error("Invalid coordinates"), t)).toBe("[tracking.invalidTelemetry]");
  });

  it("falls back to the raw message for unrecognized errors", () => {
    expect(toLiveTrackingErrorMessage(new Error("Request is not in progress"), t)).toBe("Request is not in progress");
  });
});