import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import {
  createAdminClient,
  getRequiredSecret,
  handleOptions,
  jsonResponse,
} from "../_shared/http.ts";

/**
 * delete-account
 *
 * Permanently deletes the authenticated user's account.
 *
 * Security model:
 * - Identity comes ONLY from the caller's JWT (Authorization header), verified
 *   with supabase.auth.getUser(). The request body is ignored for identity, so a
 *   caller cannot delete another user (no user_id parameter, no IDOR).
 * - config.toml sets verify_jwt = true so the platform rejects invalid tokens
 *   before the function runs; getUser() re-verifies server-side.
 * - CORS and response shaping are shared with the other functions via _shared/http.ts.
 * - Order: remove the user's private verification objects from Storage first,
 *   then delete the auth user. ON DELETE CASCADE removes profiles, vehicles,
 *   emergency contacts, service requests, orders/items, verification rows,
 *   support requests, and deletion-request rows.
 * - Only the service-role key is used for privileged operations (server-side).
 */
serve(async (request) => {
  // Handles OPTIONS preflight and non-POST (405) with shared CORS headers.
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const authHeader = request.headers.get("Authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return jsonResponse({ error: "Unauthorized." }, request, 401);
  }

  const supabaseUrl = getRequiredSecret("SUPABASE_URL");
  const anonKey =
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!anonKey) {
    return jsonResponse({ error: "Server misconfigured." }, request, 500);
  }

  // Verify the caller's JWT. Never accept an identity from the body.
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) {
    return jsonResponse({ error: "Unauthorized." }, request, 401);
  }

  const admin = createAdminClient();

  try {
    // 0. A service center with active orders blocks full deletion: those orders
    //    belong to other customers and cannot be removed. Hold for review.
    const { data: ownedCenters, error: centersError } = await admin
      .from("service_centers")
      .select("id")
      .eq("owner_id", user.id);
    if (centersError) throw centersError;

    if (ownedCenters && ownedCenters.length > 0) {
      const { data: blocked, error: blockedError } = await admin
        .from("orders")
        .select("id")
        .in("service_center_id", ownedCenters.map((c: { id: string }) => c.id))
        .limit(1)
        .maybeSingle();
      if (blockedError) throw blockedError;
      if (blocked) {
        return jsonResponse({ ok: true, status: "needs_review" }, request, 202);
      }
    }

    // 1. Delete the user's customer orders first. orders.customer_id has NO
    //    ON DELETE CASCADE, so the auth user cannot be deleted while they exist
    //    (order_items cascade automatically). Service requests cascade too.
    const { error: ordersError } = await admin.from("orders").delete().eq("customer_id", user.id);
    if (ordersError) throw ordersError;
    const { error: requestsError } = await admin.from("service_requests").delete().eq("customer_id", user.id);
    if (requestsError) throw requestsError;

    // 2. Remove private verification documents owned by this user before the
    //    auth user is gone (Storage objects are not cascaded by FK).
    const { data: docs, error: docsError } = await admin
      .from("verification_documents")
      .select("storage_path")
      .eq("user_id", user.id);

    if (docsError) {
      console.error("[delete-account] Could not load verification documents", { message: docsError.message });
      return jsonResponse({ error: "Account deletion failed. Please try again." }, request, 500);
    }

    const paths = (docs ?? [])
      .map((doc) => doc.storage_path)
      .filter((path): path is string => typeof path === "string" && path.length > 0);

    if (paths.length > 0) {
      const { error: removeError } = await admin.storage.from("verification-docs").remove(paths);
      if (removeError) {
        console.error("[delete-account] Could not remove verification objects", { message: removeError.message });
        return jsonResponse({ error: "Account deletion failed. Please try again." }, request, 500);
      }
    }

    // 3. Delete the auth user. ON DELETE CASCADE removes all related rows.
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error("[delete-account] Could not delete auth user", { message: deleteError.message });
      return jsonResponse({ error: "Account deletion failed. Please try again." }, request, 500);
    }

    return jsonResponse({ ok: true, status: "completed" }, request, 200);
  } catch (error) {
    console.error("[delete-account] Unexpected failure", { message: (error as Error).message });
    return jsonResponse({ error: "Account deletion failed. Please try again." }, request, 500);
  }
});
