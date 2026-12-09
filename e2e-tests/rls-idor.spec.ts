import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/**
 * Wave 4/5: RLS / IDOR verification against the isolated Supabase test project.
 *
 * The primary authenticated test customer (DYAD_TEST_USER_*) must never be able
 * to read, modify, or forge rows owned by another user. When
 * E2E_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_ROLE_KEY) is configured, this spec
 * creates an isolated second user and a real service_request (plus a vehicle)
 * owned by that user via the admin/service-role client, then proves the primary
 * user is blocked — cleaning everything up in `finally`.
 *
 * Schema note: `orders`/`service_requests` are SELECT-only for `authenticated`
 * (writes go through SECURITY DEFINER RPCs / service_role), so cross-user writes
 * there are denied at the privilege level; pure-RLS read/write/delete blocking is
 * also asserted on `profiles` and `vehicles`, where `authenticated` does have
 * grants but ownership policies must confine rows to their owner. If no
 * service-role key is present, the live cross-user fixture is skipped (with a
 * clear message) instead of failing on missing admin credentials.
 */

const url =
  process.env.DYAD_TEST_SUPABASE_URL ?? process.env.E2E_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const anonKey =
  process.env.DYAD_TEST_SUPABASE_ANON_KEY ??
  process.env.E2E_SUPABASE_ANON_KEY ??
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const userEmail = process.env.DYAD_TEST_USER_EMAIL ?? process.env.E2E_TEST_USER_EMAIL;
const userPassword = process.env.DYAD_TEST_USER_PASSWORD ?? process.env.E2E_TEST_USER_PASSWORD;
const serviceRoleKey = process.env.E2E_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

async function signIn(
  request: import("@playwright/test").APIRequestContext,
  email: string,
  password: string,
) {
  const response = await request.post(`${url}/auth/v1/token?grant_type=password`, {
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    data: { email, password },
  });
  expect(response.ok(), `Sign-in failed for ${email}: ${await response.text()}`).toBeTruthy();
  return (await response.json()) as { access_token: string; refresh_token: string };
}

function authHeaders(accessToken: string): Record<string, string> {
  return {
    apikey: anonKey!,
    Authorization: "Bearer " + accessToken,
    "Content-Type": "application/json",
  };
}

/** A write that returns ok() must have affected 0 rows; a 4xx is also a valid block. */
async function expectBlockedOrZeroRows(
  res: import("@playwright/test").APIResponse,
  label: string,
) {
  if (res.ok()) {
    const body = res.status() === 204 ? [] : ((await res.json()) as unknown[]);
    expect(body.length, `${label} should affect 0 rows`).toBe(0);
  }
}

test.describe("RLS / IDOR (real cross-user)", () => {
  test.skip(
    !url || !anonKey || !userEmail || !userPassword,
    "Requires Supabase test project + customer credentials",
  );

  test("primary user cannot read/update/delete/forge a second user's real rows", async ({ request }) => {
    test.skip(
      !serviceRoleKey,
      "Requires E2E_SERVICE_ROLE_KEY/SUPABASE_SERVICE_ROLE_KEY to create the isolated second user; skipping live cross-user fixture",
    );

    const admin = createClient(url!, serviceRoleKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const secondEmail = `rls-idor-${runId}@example.com`;
    const secondPassword = `RlsIdor!${runId}`;
    const marker = `RLS-IDOR-${runId}`;

    let secondUserId: string | null = null;
    let requestId: string | null = null;
    let vehicleId: string | null = null;

    try {
      // 1) Isolated second user via the admin/service-role client.
      const { data: newUser, error: createErr } = await admin.auth.admin.createUser({
        email: secondEmail,
        password: secondPassword,
        email_confirm: true,
        user_metadata: { role: "user" },
      });
      expect(createErr, `createUser failed: ${createErr?.message}`).toBeNull();
      if (!newUser?.user) throw new Error("createUser did not return a user");
      secondUserId = newUser.user.id;

      // 2) A real service_request owned by the second user (admin bypasses RLS).
      const { data: inserted, error: insertErr } = await admin
        .from("service_requests")
        .insert({
          customer_id: secondUserId,
          request_type: "towing",
          urgency: "normal",
          description: marker,
          latitude: 30,
          longitude: 31,
        })
        .select("id,customer_id,description")
        .single();
      expect(insertErr, `insert service_request failed: ${insertErr?.message}`).toBeNull();
      const insertedRow = inserted as { id: string; customer_id: string; description: string } | null;
      expect(insertedRow, "expected the inserted service_request").not.toBeNull();
      requestId = insertedRow!.id;
      expect(insertedRow!.customer_id).toBe(secondUserId);

      // 3) A real vehicle owned by the second user (pure-RLS DELETE + forged owner_id target).
      const { data: veh, error: vehErr } = await admin
        .from("vehicles")
        .insert({
          owner_id: secondUserId,
          plate_number: `${marker}-veh-own`,
          model: "Test Vehicle",
        })
        .select("id")
        .single();
      expect(vehErr, `insert vehicle failed: ${vehErr?.message}`).toBeNull();
      const vehRow = veh as { id: string } | null;
      expect(vehRow, "expected the inserted vehicle").not.toBeNull();
      vehicleId = vehRow!.id;

      // Primary authenticated session.
      const session = await signIn(request, userEmail!, userPassword!);
      const primaryHeaders = authHeaders(session.access_token);

      // a) Primary cannot READ the second user's service_request by its real id.
      const readRes = await request.get(
        `${url}/rest/v1/service_requests?id=eq.${requestId}&select=id,customer_id`,
        { headers: primaryHeaders },
      );
      expect(readRes.ok()).toBeTruthy();
      const readRows = (await readRes.json()) as Array<{ id: string; customer_id: string }>;
      expect(readRows, "RLS should hide another user's service_request by id").toEqual([]);

      // Positive control: the owner can read it (proves the row is real and the
      // primary's 0 rows is RLS, not a phantom/missing id).
      const secondSession = await signIn(request, secondEmail, secondPassword);
      const ownerRead = await request.get(
        `${url}/rest/v1/service_requests?id=eq.${requestId}&select=id,customer_id`,
        { headers: authHeaders(secondSession.access_token) },
      );
      expect(ownerRead.ok()).toBeTruthy();
      expect(
        ((await ownerRead.json()) as unknown[]).length,
        "owner should read its own service_request",
      ).toBe(1);

      // b1) Primary cannot UPDATE that specific record (blocked; admin confirms untouched).
      const updRes = await request.patch(`${url}/rest/v1/service_requests?id=eq.${requestId}`, {
        headers: { ...primaryHeaders, Prefer: "return=representation" },
        data: { description: `${marker}-hacked` },
      });
      await expectBlockedOrZeroRows(updRes, "PATCH service_request (other user's row)");
      const afterUpd = await admin.from("service_requests").select("description").eq("id", requestId).single();
      expect(afterUpd.error).toBeNull();
      expect(
        (afterUpd.data as { description: string } | null)?.description,
        "service_request must remain unchanged",
      ).toBe(marker);

      // b2) Primary cannot DELETE that specific record (blocked; admin confirms still present).
      const delRes = await request.delete(`${url}/rest/v1/service_requests?id=eq.${requestId}`, {
        headers: { ...primaryHeaders, Prefer: "return=representation" },
      });
      await expectBlockedOrZeroRows(delRes, "DELETE service_request (other user's row)");
      const afterDel = await admin.from("service_requests").select("id").eq("id", requestId).maybeSingle();
      expect(afterDel.error).toBeNull();
      expect((afterDel.data as { id: string } | null)?.id, "service_request must still exist").toBe(requestId);

      // b3) Pure RLS: primary cannot UPDATE the second user's profile (grant exists, policy is owner-only).
      const profUpd = await request.patch(`${url}/rest/v1/profiles?id=eq.${secondUserId}`, {
        headers: { ...primaryHeaders, Prefer: "return=representation" },
        data: { display_name: `${marker}-hacked` },
      });
      await expectBlockedOrZeroRows(profUpd, "PATCH profiles (other user's row)");
      const afterProf = await admin.from("profiles").select("display_name").eq("user_id", secondUserId).single();
      expect(afterProf.error).toBeNull();
      expect(
        (afterProf.data as { display_name: string } | null)?.display_name,
        "profile must remain unchanged",
      ).not.toBe(`${marker}-hacked`);

      // b4) Pure RLS: primary cannot DELETE the second user's vehicle (grant exists, policy is owner-only).
      if (vehicleId) {
        const vehDel = await request.delete(`${url}/rest/v1/vehicles?id=eq.${vehicleId}`, {
          headers: { ...primaryHeaders, Prefer: "return=representation" },
        });
        await expectBlockedOrZeroRows(vehDel, "DELETE vehicles (other user's row)");
        const afterVeh = await admin.from("vehicles").select("id").eq("id", vehicleId).maybeSingle();
        expect(afterVeh.error).toBeNull();
        expect((afterVeh.data as { id: string } | null)?.id, "vehicle must still exist").toBe(vehicleId);
      }

      // c1) Primary cannot INSERT a forged service_request carrying the second user's customer_id.
      const forgedReq = await request.post(`${url}/rest/v1/service_requests`, {
        headers: primaryHeaders,
        data: {
          customer_id: secondUserId,
          request_type: "towing",
          urgency: "normal",
          description: `${marker}-forged`,
          latitude: 30,
          longitude: 31,
        },
      });
      expect(forgedReq.ok(), "RLS should reject forged service_request insert (customer_id)").toBe(false);
      const forgedReqCount = await admin.from("service_requests").select("id").eq("description", `${marker}-forged`);
      expect(forgedReqCount.error).toBeNull();
      expect((forgedReqCount.data ?? []).length, "no forged service_request should exist").toBe(0);

      // c2) Primary cannot INSERT a forged vehicle carrying the second user's owner_id (RLS WITH CHECK).
      const forgedVeh = await request.post(`${url}/rest/v1/vehicles`, {
        headers: primaryHeaders,
        data: {
          owner_id: secondUserId,
          plate_number: `${marker}-forged`,
          model: "Test Vehicle",
        },
      });
      expect(forgedVeh.ok(), "RLS should reject forged vehicle insert (owner_id)").toBe(false);
      const forgedVehCount = await admin.from("vehicles").select("id").eq("plate_number", `${marker}-forged`);
      expect(forgedVehCount.error).toBeNull();
      expect((forgedVehCount.data ?? []).length, "no forged vehicle should exist").toBe(0);
    } finally {
      // Best-effort cleanup so a failed assertion never leaves orphaned rows/users.
      if (requestId) {
        const { error } = await admin.from("service_requests").delete().eq("id", requestId);
        if (error) console.warn(`cleanup: delete service_request failed: ${error.message}`);
      }
      if (vehicleId) {
        const { error } = await admin.from("vehicles").delete().eq("id", vehicleId);
        if (error) console.warn(`cleanup: delete vehicle failed: ${error.message}`);
      }
      if (secondUserId) {
        const { error } = await admin.auth.admin.deleteUser(secondUserId);
        if (error) console.warn(`cleanup: delete user failed: ${error.message}`);
      }
    }
  });
});
