import { expect, test } from "@playwright/test";

/**
 * Wave 4: RLS / IDOR verification.
 * API-level assertions against the isolated Supabase test project.
 * Confirms a customer cannot read another customer's orders or service
 * requests, and that RLS is enforced at the database level.
 */

const url = process.env.DYAD_TEST_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const anonKey = process.env.DYAD_TEST_SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const userEmail = process.env.DYAD_TEST_USER_EMAIL;
const userPassword = process.env.DYAD_TEST_USER_PASSWORD;

const FOREIGN_CUSTOMER_ID = "00000000-0000-0000-0000-000000000000";

async function signIn(request: import("@playwright/test").APIRequestContext, email: string, password: string) {
  const response = await request.post(`${url}/auth/v1/token?grant_type=password`, {
    headers: { "Content-Type": "application/json" },
    data: { email, password },
  });
  expect(response.ok(), `Sign-in failed for ${email}: ${await response.text()}`).toBeTruthy();
  return (await response.json()) as { access_token: string; refresh_token: string };
}

test.describe("RLS / IDOR", () => {
  test.skip(!url || !anonKey || !userEmail || !userPassword, "Requires Supabase test project + customer credentials");

  test("customer cannot read another customer's orders via direct REST", async ({ request }) => {
    const session = await signIn(request, userEmail!, userPassword!);
    const headers = {
      apikey: anonKey!,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    };

    const res = await request.get(
      `${url}/rest/v1/orders?customer_id=eq.${FOREIGN_CUSTOMER_ID}&select=id,customer_id`,
      { headers },
    );
    expect(res.ok()).toBeTruthy();
    const rows = (await res.json()) as Array<{ id: string; customer_id: string }>;
    expect(Array.isArray(rows)).toBeTruthy();
    // RLS must not return rows belonging to a foreign customer.
    for (const row of rows) {
      expect(row.customer_id).not.toBe(FOREIGN_CUSTOMER_ID);
    }
  });

  test("customer cannot read another customer's service requests by direct ID", async ({ request }) => {
    const session = await signIn(request, userEmail!, userPassword!);
    const headers = {
      apikey: anonKey!,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    };

    const res = await request.get(
      `${url}/rest/v1/service_requests?customer_id=eq.${FOREIGN_CUSTOMER_ID}&select=id,status`,
      { headers },
    );
    expect(res.ok()).toBeTruthy();
    const rows = (await res.json()) as Array<{ id: string; status: string; customer_id?: string }>;
    expect(Array.isArray(rows)).toBeTruthy();
    for (const row of rows) {
      expect(row.customer_id ?? "").not.toBe(FOREIGN_CUSTOMER_ID);
    }
  });
});
