import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseMock } from "./helpers/mock-supabase";

vi.mock("../../integrations/supabase/client", async () => {
  const { supabaseMock } = await import("./helpers/mock-supabase");
  return { supabase: supabaseMock };
});

import {
  acceptRequestOffer,
  cancelServiceRequest,
  createServiceRequest,
  declineServiceRequest,
  completeServiceRequestWithPin,
  getCustomerRequests,
  getCustomerVehicles,
  getOwnCenter,
  getVendorDashboardStats,
  getVendorOffers,
  getVendorRequests,
  searchNearbyCenters,
  setCenterOnline,
  submitRequestOffer,
  transitionServiceRequest,
} from "../request-service";

beforeEach(() => {
  supabaseMock.reset();
});

const validRequest = {
  requestType: "towing" as const,
  urgency: "normal" as const,
  description: "Car won't start",
  latitude: 30.0,
  longitude: 31.0,
};

describe("createServiceRequest validation", () => {
  it("rejects latitude out of range", async () => {
    await expect(createServiceRequest({ ...validRequest, latitude: 91 })).rejects.toThrow(
      "Enter valid latitude and longitude coordinates.",
    );
    expect(supabaseMock.rpc).not.toHaveBeenCalled();
  });

  it("rejects longitude out of range", async () => {
    await expect(createServiceRequest({ ...validRequest, longitude: -181 })).rejects.toThrow(
      "Enter valid latitude and longitude coordinates.",
    );
  });

  it("rejects non-finite latitude", async () => {
    await expect(createServiceRequest({ ...validRequest, latitude: Number.NaN })).rejects.toThrow(
      "Enter valid latitude and longitude coordinates.",
    );
  });

  it("rejects a description shorter than 5 characters", async () => {
    await expect(createServiceRequest({ ...validRequest, description: "abc" })).rejects.toThrow(
      "Description must be between 5 and 2000 characters.",
    );
  });

  it("rejects a description longer than 2000 characters", async () => {
    await expect(createServiceRequest({ ...validRequest, description: "x".repeat(2001) })).rejects.toThrow(
      "Description must be between 5 and 2000 characters.",
    );
  });

  it("rejects an address longer than 300 characters", async () => {
    await expect(createServiceRequest({ ...validRequest, address: "x".repeat(301) })).rejects.toThrow(
      "Address must be 300 characters or fewer.",
    );
  });

  it("rejects a scheduled time in the past", async () => {
    await expect(
      createServiceRequest({ ...validRequest, scheduledAt: new Date(Date.now() - 60_000).toISOString() }),
    ).rejects.toThrow("Scheduled time must be in the future.");
  });
});

describe("createServiceRequest success", () => {
  it("maps params to the RPC and returns the new request id", async () => {
    supabaseMock.setRpc("create_service_request", "req-123");
    const id = await createServiceRequest({
      requestType: "battery",
      urgency: "urgent",
      description: "Battery dead",
      latitude: 30.1,
      longitude: 31.2,
      address: "123 St",
      vehicleId: "v1",
      scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
      assignedCenterId: "c1",
    });
    expect(id).toBe("req-123");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("create_service_request", {
      p_request_type: "battery",
      p_urgency: "urgent",
      p_description: "Battery dead",
      p_latitude: 30.1,
      p_longitude: 31.2,
      p_address: "123 St",
      p_vehicle_id: "v1",
      p_scheduled_at: expect.any(String),
      p_assigned_center_id: "c1",
    });
  });
});

describe("searchNearbyCenters", () => {
  it("applies defaults and trims the query", async () => {
    supabaseMock.setRpc("search_nearby_centers", [{ id: "c1" }]);
    const result = await searchNearbyCenters({ latitude: 30, longitude: 31, query: "  garage  " });
    expect(result).toEqual([{ id: "c1" }]);
    expect(supabaseMock.rpc).toHaveBeenCalledWith("search_nearby_centers", {
      p_latitude: 30,
      p_longitude: 31,
      p_radius_km: 20,
      p_service_type: null,
      p_open_now: null,
      p_query: "garage",
    });
  });

  it("propagates RPC errors", async () => {
    supabaseMock.setRpc("search_nearby_centers", null, { message: "db down" });
    await expect(searchNearbyCenters({ latitude: 30, longitude: 31 })).rejects.toThrow("db down");
  });
});

describe("getVendorDashboardStats", () => {
  it("returns the first stat row", async () => {
    supabaseMock.setRpc("get_service_center_dashboard_stats", [
      { active_requests: 3, completed_jobs: 10, total_earnings: 500 },
    ]);
    expect(await getVendorDashboardStats("c1")).toEqual({ active_requests: 3, completed_jobs: 10, total_earnings: 500 });
  });

  it("returns zeros when there are no rows", async () => {
    supabaseMock.setRpc("get_service_center_dashboard_stats", []);
    expect(await getVendorDashboardStats("c1")).toEqual({ active_requests: 0, completed_jobs: 0, total_earnings: 0 });
  });
});

describe("getCustomerRequests", () => {
  it("attaches offers to each request and queries offers by request ids", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("service_requests", [
      { id: "r1", customer_id: "u1", status: "pending" },
      { id: "r2", customer_id: "u1", status: "offered" },
    ]);
    supabaseMock.setRead("request_offers", [
      { id: "o1", request_id: "r1", price: 100, service_center_id: "c1" },
      { id: "o2", request_id: "r2", price: 200, service_center_id: "c2" },
    ]);

    const result = await getCustomerRequests("u1");
    expect(result).toHaveLength(2);
    expect(result[0].offers).toEqual([expect.objectContaining({ id: "o1" })]);
    expect(result[1].offers).toEqual([expect.objectContaining({ id: "o2" })]);

    const offersQuery = supabaseMock.queries.find((q) => q.table === "request_offers");
    expect(offersQuery?.ops).toContainEqual(["in", ["request_id", ["r1", "r2"]]]);
  });

  it("returns an empty list and does not query offers when there are no requests", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("service_requests", []);
    const result = await getCustomerRequests("u1");
    expect(result).toEqual([]);
    expect(supabaseMock.queries.some((q) => q.table === "request_offers")).toBe(false);
  });
});

describe("getVendorRequests", () => {
  it("paginates and filters by the given status", async () => {
    supabaseMock.setUser({ id: "v1" });
    supabaseMock.setRead("profiles", { role: "vendor" });
    supabaseMock.setRead("service_requests", [{ id: "r1" }]);
    const result = await getVendorRequests(2, 10, "pending");
    expect(result).toHaveLength(1);

    const q = supabaseMock.queries.find((x) => x.table === "service_requests");
    expect(q?.ops).toContainEqual(["range", [20, 29]]);
    expect(q?.ops).toContainEqual(["eq", ["status", "pending"]]);
  });

  it("clamps page size to 100 and defaults to open statuses when no status is given", async () => {
    supabaseMock.setUser({ id: "v1" });
    supabaseMock.setRead("profiles", { role: "vendor" });
    supabaseMock.setRead("service_requests", []);
    await getVendorRequests(0, 500);
    const q = supabaseMock.queries.find((x) => x.table === "service_requests");
    expect(q?.ops).toContainEqual(["range", [0, 99]]);
    expect(q?.ops).toContainEqual(["in", ["status", ["pending", "offered", "accepted", "in_progress"]]]);
  });
});

describe("getCustomerVehicles", () => {
  it("queries vehicles by owner", async () => {
    supabaseMock.setRead("vehicles", [{ id: "v1", make: "Toyota", model: "Corolla", year: 2020, plate_number: "ABC" }]);
    const result = await getCustomerVehicles("u1");
    expect(result).toHaveLength(1);
    const q = supabaseMock.queries.find((x) => x.table === "vehicles");
    expect(q?.ops).toContainEqual(["eq", ["owner_id", "u1"]]);
  });
});

describe("getOwnCenter", () => {
  it("returns the owned center", async () => {
    supabaseMock.setRead("service_centers", [{ id: "c1", is_online: true, verification_status: "approved" }]);
    expect(await getOwnCenter("u1")).toEqual({ id: "c1", is_online: true, verification_status: "approved" });
  });

  it("returns null when the owner has no center", async () => {
    supabaseMock.setRead("service_centers", []);
    expect(await getOwnCenter("u1")).toBeNull();
  });
});

describe("setCenterOnline", () => {
  it("updates the center online status", async () => {
    supabaseMock.setWrite("service_centers", null);
    await setCenterOnline("u1", true);
    const updateEntry = supabaseMock.queries.find((q) => q.ops.some(([m]) => m === "update"));
    expect(updateEntry?.ops).toContainEqual(["update", [{ is_online: true }]]);
    const eqEntry = supabaseMock.queries.find((q) => q.ops.some(([m]) => m === "eq"));
    expect(eqEntry?.ops).toContainEqual(["eq", ["owner_id", "u1"]]);
  });
});

describe("offer/transition RPCs", () => {
  it("submitRequestOffer maps params and returns the offer id", async () => {
    supabaseMock.setRpc("submit_request_offer", "offer-1");
    const id = await submitRequestOffer("r1", 250, "arriving in 10", 10);
    expect(id).toBe("offer-1");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("submit_request_offer", {
      p_request_id: "r1",
      p_price: 250,
      p_message: "arriving in 10",
      p_estimated_arrival_minutes: 10,
      p_currency: "EGP",
    });
  });

  it("submitRequestOffer nulls an empty message and null ETA", async () => {
    supabaseMock.setRpc("submit_request_offer", "offer-2");
    await submitRequestOffer("r1", 100, "", null);
    expect(supabaseMock.rpc).toHaveBeenCalledWith(
      "submit_request_offer",
      expect.objectContaining({ p_message: null, p_estimated_arrival_minutes: null }),
    );
  });

  it("dispatches accept/decline/cancel/transition to the correct RPCs", async () => {
    supabaseMock.setRpc("accept_request_offer", "ok");
    expect(await acceptRequestOffer("o1")).toBe("ok");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("accept_request_offer", { p_offer_id: "o1" });

    supabaseMock.setRpc("decline_service_request", null);
    await declineServiceRequest("r1");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("decline_service_request", { p_request_id: "r1" });

    supabaseMock.setRpc("cancel_service_request", "ok");
    expect(await cancelServiceRequest("r1")).toBe("ok");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("cancel_service_request", {
      p_request_id: "r1",
      p_reason_code: null,
      p_note: null,
    });

    supabaseMock.setRpc("transition_service_request", "ok");
    expect(await transitionServiceRequest("r1", "in_progress")).toBe("ok");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("transition_service_request", {
      p_request_id: "r1",
      p_to_status: "in_progress",
    });

    supabaseMock.setRpc("complete_service_request_with_pin", "ok");
    expect(await completeServiceRequestWithPin("r1", "1234")).toBe("ok");
    expect(supabaseMock.rpc).toHaveBeenCalledWith("complete_service_request_with_pin", {
      p_request_id: "r1",
      p_pin: "1234",
      p_reason_code: null,
      p_note: null,
    });
  });
});

describe("getVendorOffers", () => {
  it("queries offers by service center", async () => {
    supabaseMock.setRead("request_offers", [{ id: "o1", service_center_id: "c1" }]);
    const result = await getVendorOffers("c1");
    expect(result).toHaveLength(1);
    const q = supabaseMock.queries.find((x) => x.table === "request_offers");
    expect(q?.ops).toContainEqual(["eq", ["service_center_id", "c1"]]);
  });
});

describe("getCustomerRequests authorization", () => {
  it("rejects when there is no authenticated user", async () => {
    supabaseMock.setUser(null);
    supabaseMock.setRead("service_requests", [{ id: "r1", customer_id: "u1" }]);
    await expect(getCustomerRequests("u1")).rejects.toThrow(/Unauthorized/i);
    expect(supabaseMock.queries.some((q) => q.table === "service_requests")).toBe(false);
  });

  it("rejects a customerId that does not match the authenticated user", async () => {
    supabaseMock.setUser({ id: "u2" });
    supabaseMock.setRead("service_requests", [{ id: "r1", customer_id: "u1" }]);
    await expect(getCustomerRequests("u1")).rejects.toThrow(/Forbidden/i);
    expect(supabaseMock.queries.some((q) => q.table === "service_requests")).toBe(false);
  });
});

describe("getVendorRequests authorization", () => {
  it("rejects a non-vendor caller before querying requests", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("profiles", { role: "user" });
    supabaseMock.setRead("service_requests", [{ id: "r1" }]);
    await expect(getVendorRequests()).rejects.toThrow(/Forbidden/i);
    expect(supabaseMock.queries.some((q) => q.table === "service_requests")).toBe(false);
  });

  it("rejects when there is no authenticated user", async () => {
    supabaseMock.setUser(null);
    await expect(getVendorRequests()).rejects.toThrow(/Unauthorized/i);
    expect(supabaseMock.queries.some((q) => q.table === "service_requests")).toBe(false);
  });
});
