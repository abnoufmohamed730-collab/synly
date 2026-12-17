import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { handleOptions, jsonResponse, parseJson } from "../_shared/http.ts";
import { isValidEmailAddress, validateEmailPayload } from "./validation.ts";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const RESEND_TIMEOUT_MS = 15_000;

interface ResendErrorPayload {
  name?: string;
  code?: string | number;
  error?: { code?: string | number };
}

function sanitizeCode(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value).slice(0, 40);
  if (typeof value !== "string") return "unknown";
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "unknown";
}

async function readResendErrorCode(response: Response): Promise<string> {
  const payload = await response.json().catch(() => null) as ResendErrorPayload | null;
  return sanitizeCode(payload?.name ?? payload?.code ?? payload?.error?.code);
}

/**
 * send-email
 *
 * Server-side transactional email through Resend.
 *
 * Security model:
 * - Requires a Bearer JWT and re-verifies it with supabase.auth.getUser().
 *   Identity comes only from the token; the request body never carries a user
 *   id (no IDOR).
 * - RESEND_API_KEY / RESEND_FROM_EMAIL are read from Deno.env (Supabase Secrets)
 *   and are never exposed to the client. They must NOT be VITE_* variables.
 * - Validates and normalizes the payload before sending; unknown fields are
 *   ignored. Recipients are a single address.
 * - Never logs the API key, the request body, or full Resend error bodies.
 *   Only a sanitized status/code is written to the function log.
 * - With a template, no text/html is sent (Resend rejects that combination).
 * - `locale` is forwarded as a Resend tag (en/ar only).
 */
serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;

  const authHeader = request.headers.get("Authorization") ?? "";
  if (!authHeader.toLowerCase().startsWith("bearer ")) {
    return jsonResponse({ error: "Unauthorized." }, request, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
  const anonKey = (Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY") ?? "").trim();
  if (!supabaseUrl || !anonKey) {
    return jsonResponse({ error: "Server misconfigured." }, request, 500);
  }

  // Verify the caller's JWT with Supabase Auth.
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: userError } = await userClient.auth.getUser();
  if (userError || !user) {
    return jsonResponse({ error: "Unauthorized." }, request, 401);
  }

  const payload = await parseJson(request);
  const validated = validateEmailPayload(payload);
  if (!validated.ok) {
    return jsonResponse({ error: validated.error, code: "invalid_request" }, request, 400);
  }

  // Server-side secrets: never VITE_* and never committed.
  const apiKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const from = Deno.env.get("RESEND_FROM_EMAIL")?.trim();
  if (!apiKey || !from || !isValidEmailAddress(from)) {
    return jsonResponse({ error: "Email delivery is temporarily unavailable." }, request, 503);
  }

  const body: Record<string, unknown> = {
    from,
    to: [validated.value.to],
    subject: validated.value.subject,
  };
  if (validated.value.html !== undefined) body.html = validated.value.html;
  if (validated.value.text !== undefined) body.text = validated.value.text;
  if (validated.value.template) body.template = validated.value.template;
  if (validated.value.locale) body.tags = [{ name: "locale", value: validated.value.locale }];

  let response: Response;
  try {
    response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: "Bearer ".concat(apiKey),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });
  } catch {
    console.error("[send-email] Resend request failed (network or timeout)");
    return jsonResponse({ error: "Email delivery is temporarily unavailable." }, request, 502);
  }

  if (!response.ok) {
    const code = await readResendErrorCode(response);
    // Log metadata only: never the API key or the request/response body.
    console.error("[send-email] Resend rejected the request", { status: response.status, code });
    return jsonResponse(
      { error: "Email delivery failed. Please try again later.", code: "resend_error" },
      request,
      502,
    );
  }

  const data = await response.json().catch(() => null) as { id?: string } | null;
  return jsonResponse({ ok: true, id: typeof data?.id === "string" ? data.id : null }, request, 200);
});