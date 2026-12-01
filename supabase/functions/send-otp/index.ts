import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  createAdminClient,
  generateSixDigitOtp,
  getRequiredSecret,
  hasRequiredSecrets,
  handleOptions,
  hmacValue,
  isE164,
  jsonResponse,
  parseJson,
} from "../_shared/http.ts";

const genericResponse = { ok: true, message: "If an account matches that number, a verification code will be sent." };

async function sendWhatsApp(phone: string, otp: string, language: "ar" | "en"): Promise<void> {
  const token = getRequiredSecret("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = getRequiredSecret("WHATSAPP_PHONE_NUMBER_ID");
  const template = getRequiredSecret(language === "ar" ? "WHATSAPP_OTP_TEMPLATE_AR" : "WHATSAPP_OTP_TEMPLATE");
  const response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "template", template: { name: template, language: { code: language }, components: [{ type: "body", parameters: [{ type: "text", text: otp }] }] } }),
  });
  if (!response.ok) throw new Error("WhatsApp delivery failed");
}

async function sendSms(phone: string, otp: string, language: "ar" | "en"): Promise<void> {
  const sid = getRequiredSecret("SMS_PROVIDER_SID");
  const token = getRequiredSecret("SMS_PROVIDER_TOKEN");
  const from = getRequiredSecret("SMS_FROM_NUMBER");
  const message = language === "ar" ? `رمز التحقق الخاص بك في Synly هو ${otp}. تنتهي صلاحيته خلال 5 دقائق.` : `Your Synly verification code is ${otp}. It expires in 5 minutes.`;
  const body = new URLSearchParams({ To: phone, From: from, Body: message });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  if (!response.ok) throw new Error("SMS delivery failed");
}

serve(async (request) => {
  const preflight = handleOptions(request);
  if (preflight) return preflight;
  const payload = await parseJson(request);
  const phone = typeof payload?.phone === "string" ? payload.phone.trim() : "";
  const channel = payload?.channel;
  const language = payload?.language === "ar" ? "ar" : "en";
  if (!isE164(phone) || (channel !== "whatsapp" && channel !== "sms")) return jsonResponse({ error: "Enter a valid E.164 phone number and delivery channel." }, request, 400);
  if (!hasRequiredSecrets(["OTP_HASH_SECRET"])) return jsonResponse({ error: "Password recovery is temporarily unavailable." }, request, 503);
  const providerSecrets = channel === "whatsapp"
    ? ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", language === "ar" ? "WHATSAPP_OTP_TEMPLATE_AR" : "WHATSAPP_OTP_TEMPLATE"]
    : ["SMS_PROVIDER_SID", "SMS_PROVIDER_TOKEN", "SMS_FROM_NUMBER"];
  if (!hasRequiredSecrets(providerSecrets)) return jsonResponse({ error: `${channel === "whatsapp" ? "WhatsApp" : "SMS"} delivery is not configured.` }, request, 503);

  try {
      const admin = createAdminClient();
      // Only the rate-limit reservation runs synchronously on the response path so an
      // attacker cannot infer whether a phone number has an account from response timing.
      const { data: reserved, error: limitError } = await admin.rpc("reserve_password_reset_otp", { p_phone_e164: phone });
      if (limitError) throw new Error("OTP rate limit reservation failed");
      if (!reserved) return jsonResponse({ error: "Please wait before requesting another code.", code: "cooldown", retryAfter: 60 }, request, 429, { "Retry-After": "60" });
    } catch {
      console.error("[send-otp] OTP reservation failed");
      return jsonResponse({ error: "Password recovery is temporarily unavailable.", code: "service_unavailable" }, request, 503);
    }
  
    // Account lookup, token creation, and provider delivery all run off the response path.
    const work = (async () => {
        try {
          const admin = createAdminClient();
          const { data: profile, error: profileError } = await admin.from("profiles").select("user_id").eq("phone_e164", phone).maybeSingle();
        if (profileError || !profile?.user_id) return;
  
        const otp = generateSixDigitOtp();
        const otpHash = await hmacValue(`${phone}:${otp}`, getRequiredSecret("OTP_HASH_SECRET"));
        const { error: invalidateError } = await admin.from("password_reset_otps").update({ used_at: new Date().toISOString() }).eq("phone_e164", phone).is("used_at", null);
        if (invalidateError) throw new Error("Could not invalidate prior OTPs");
        const { error: insertError } = await admin.from("password_reset_otps").insert({ phone_e164: phone, otp_hash: otpHash, expires_at: new Date(Date.now() + 5 * 60_000).toISOString() });
        if (insertError) throw new Error("OTP storage failed");
        await (channel === "whatsapp" ? sendWhatsApp(phone, otp, language) : sendSms(phone, otp, language));
      } catch {
        console.error("[send-otp] OTP processing or delivery failed");
      }
    })();
  
    const edgeRuntime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(promise: Promise<void>): void } }).EdgeRuntime;
    if (edgeRuntime) edgeRuntime.waitUntil(work);
    else void work;
  
    return jsonResponse(genericResponse, request, 202);
  });
