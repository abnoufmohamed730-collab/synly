import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseMock } from "./helpers/mock-supabase";

vi.mock("../../integrations/supabase/client", async () => {
  const { supabaseMock } = await import("./helpers/mock-supabase");
  return { supabase: supabaseMock };
});

import { exportAccountData, getLatestDeletionRequest, requestAccountDeletion } from "../account-data-service";

const USER = { id: "u1", email: "customer@example.com", created_at: "2026-01-01T00:00:00Z" };

function seedEmptyAccount(overrides: Record<string, unknown> = {}) {
  supabaseMock.setUser(USER);
  supabaseMock.setRead("profiles", null);
  supabaseMock.setRead("user_preferences", null);
  supabaseMock.setRead("vehicles", []);
  supabaseMock.setRead("emergency_contacts", []);
  supabaseMock.setRead("service_requests", []);
  supabaseMock.setRead("orders", []);
  supabaseMock.setRead("support_requests", []);
  supabaseMock.setRead("verification_documents", []);
  supabaseMock.setRead("notifications", []);
  supabaseMock.setRead("account_deletion_requests", []);
  supabaseMock.setRead("service_centers", null);
  Object.entries(overrides).forEach(([table, value]) => supabaseMock.setRead(table, value));
}

beforeEach(() => {
  supabaseMock.reset();
});

describe("exportAccountData", () => {
  it("exports the account with empty collections when the user has no center", async () => {
    seedEmptyAccount({
      profiles: { user_id: "u1", display_name: "Ali", role: "customer" },
      user_preferences: { unit: "km", notifications_enabled: true },
    });

    const result = await exportAccountData();

    expect(result.schemaVersion).toBe(1);
    expect(result.account).toEqual({ id: "u1", email: "customer@example.com", createdAt: "2026-01-01T00:00:00Z" });
    expect(result.profile).toEqual({ user_id: "u1", display_name: "Ali", role: "customer" });
    expect(result.serviceCenter).toBeNull();
    expect(result.vehicles).toEqual([]);
    expect(result.verificationDocuments).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("records a warning and continues when a table fails", async () => {
    seedEmptyAccount({
      notifications: null,
      // force a read error on notifications
    });
    // override notifications with an explicit error
    supabaseMock.setRead("notifications", null, { message: "notifications unavailable" });

    const result = await exportAccountData();

    expect(result.notifications).toEqual([]);
    expect(result.warnings).toContain("notifications: notifications unavailable");
  });

  it("marks verification documents without a storage path as missing_path without downloading", async () => {
    seedEmptyAccount({
      verification_documents: [{ id: "d1", doc_type: "license", storage_path: null, status: "pending" }],
    });

    const result = await exportAccountData();

    expect(result.verificationDocuments).toHaveLength(1);
    expect(result.verificationDocuments[0].storageError).toBe("missing_path");
    expect(result.verificationDocuments[0].fileDataUrl).toBeNull();
    expect(supabaseMock.storage.from).not.toHaveBeenCalled();
  });

  it("marks verification documents whose download fails as unavailable", async () => {
    seedEmptyAccount({
      verification_documents: [{ id: "d1", doc_type: "license", storage_path: "folder/d1.pdf", status: "pending" }],
    });
    supabaseMock.setDownload({ data: null, error: { message: "storage down" } });

    const result = await exportAccountData();

    expect(result.verificationDocuments).toHaveLength(1);
    expect(result.verificationDocuments[0].storageError).toBe("unavailable");
    expect(result.verificationDocuments[0].fileDataUrl).toBeNull();
    expect(supabaseMock.storage.from).toHaveBeenCalledWith("verification-docs");
    expect(supabaseMock.download).toHaveBeenCalledWith("folder/d1.pdf");
  });

  it("includes the service center block and its related data when the user owns a center", async () => {
    seedEmptyAccount({
      service_centers: { id: "c1", name: "Shop", is_online: true, verification_status: "approved" },
      service_center_hours: [],
      service_center_payment_methods: [],
      service_center_social_links: [],
      catalog_items: [],
    });

    const result = await exportAccountData();

    expect(result.serviceCenter).not.toBeNull();
    expect((result.serviceCenter as { id?: string } | null)?.id).toBe("c1");
    expect(result.serviceCenter?.hours).toEqual([]);
    expect(result.serviceCenter?.paymentMethods).toEqual([]);
    expect(result.serviceCenter?.socialLinks).toEqual([]);
    expect(result.catalogItems).toEqual([]);
    expect(result.serviceCenterOrders).toEqual([]);
    expect(result.serviceCenterOffers).toEqual([]);
  });
});

describe("requestAccountDeletion", () => {
  it("creates a pending deletion request and returns it", async () => {
    supabaseMock.setUser({ id: "u1" });
    const created = { id: "dr1", status: "pending", created_at: "2026-01-01T00:00:00Z" };
    supabaseMock.setWrite("account_deletion_requests", created);

    const result = await requestAccountDeletion();

    expect(result).toEqual(created);
    const insertEntry = supabaseMock.queries.find((q) => q.ops.some(([m]) => m === "insert"));
    expect(insertEntry?.ops).toContainEqual(["insert", [{ user_id: "u1", status: "pending" }]]);
  });

  it("returns the existing pending request on a unique violation", async () => {
    supabaseMock.setUser({ id: "u1" });
    const existing = { id: "dr1", status: "pending", created_at: "2026-01-01T00:00:00Z" };
    supabaseMock.setWrite("account_deletion_requests", null, { code: "23505", message: "duplicate key" });
    supabaseMock.setRead("account_deletion_requests", existing);

    const result = await requestAccountDeletion();

    expect(result).toEqual(existing);
  });

  it("throws when the insert fails for another reason", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setWrite("account_deletion_requests", null, { code: "42501", message: "permission denied" });

    await expect(requestAccountDeletion()).rejects.toThrow("permission denied");
  });
});

describe("getLatestDeletionRequest", () => {
  it("returns the latest deletion request", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("account_deletion_requests", { id: "dr1", status: "pending", created_at: "2026-01-01T00:00:00Z" });

    expect(await getLatestDeletionRequest()).toEqual({ id: "dr1", status: "pending", created_at: "2026-01-01T00:00:00Z" });
  });

  it("returns null when there is no request", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("account_deletion_requests", null);

    expect(await getLatestDeletionRequest()).toBeNull();
  });

  it("throws when the lookup fails", async () => {
    supabaseMock.setUser({ id: "u1" });
    supabaseMock.setRead("account_deletion_requests", null, { message: "db down" });

    await expect(getLatestDeletionRequest()).rejects.toThrow("db down");
  });
});
