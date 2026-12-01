import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  createAdminClient,
  generateSixDigitOtp,
  getClientIp,
  getRequiredSecret,
  hasRequiredSecrets,
  handleOptions,
  hmacValue,
  isE164,
  jsonResponse,
  parseJson,
  verifyCaptchaToken,
  type CaptchaProvider,
} from "../_shared/http.ts";

const genericResponse = { ok: true, message: "If an account matches that number, a verification code will be sent." };

class ProviderDeliveryError extends Error {
  constructor(readonly provider: "WhatsApp" | "SMS", readonly status: number, readonly code: string) {
    super("OTP provider rejected the delivery request");
  }
}

function readIntegerSetting(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name)?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`Invalid setting: ${name}`);
  return value;
}

function captchaSettings(): { provider: CaptchaProvider; secret: string } | null {
  const providerValue = Deno.env.get("OTP_CAPTCHA_PROVIDER")?.trim().toLowerCase();
  const secret = Deno.env.get("OTP_CAPTCHA_SECRET")?.trim();
  if (!providerValue && !secret) return null;
  if (!secret || !["turnstile", "hcaptcha", "recaptcha"].includes(providerValue ?? "")) {
    throw new Error("Invalid CAPTCHA configuration");
  }
  return { provider: providerValue as CaptchaProvider, secret };
}

async function providerErrorCode(response: Response): Promise<string> {
  const result = await response.json().catch(() => null) as { code?: string | number; error?: { code?: string | number } } | null;
  const code = result?.error?.code ?? result?.code;
  return (typeof code === "string" || typeof code === "number")
    ? String(code).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "unknown"
    : "unknown";
}

async function sendWhatsApp(phone: string, otp: string, language: "ar" | "en"): Promise<void> {
  const token = getRequiredSecret("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = getRequiredSecret("WHATSAPP_PHONE_NUMBER_ID");
  const template = getRequiredSecret(language === "ar" ? "WHATSAPP_OTP_TEMPLATE_AR" : "WHATSAPP_OTP_TEMPLATE");
  const buttonSubtype = Deno.env.get("WHATSAPP_OTP_BUTTON_SUB_TYPE")?.trim().toLowerCase();
  if (buttonSubtype && buttonSubtype !== "copy_code" && buttonSubtype !== "url") throw new Error("Invalid WhatsApp OTP button configuration");
  const components: Record<string, unknown>[] = [
    { type: "body", parameters: [{ type: "text", text: otp }] },
  ];
  if (buttonSubtype) {
    components.push({ type: "button", sub_type: buttonSubtype, index: "0", parameters: [{ type: "text", text: otp }] });
  }
  let response: Response;
  try {
    response = await fetch(`https://graph.facebook.com/v20.0/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: phone,
        type: "template",
        template: { name: template, language: { code: language }, components },
      }),
    });
  } catch {
    throw new ProviderDeliveryError("WhatsApp", 0, "network_error");
  }
  if (!response.ok) throw new ProviderDeliveryError("WhatsApp", response.status, await providerErrorCode(response));
}

async function sendSms(phone: string, otp: string, language: "ar" | "en"): Promise<void> {
  const sid = getRequiredSecret("SMS_PROVIDER_SID");
  const token = getRequiredSecret("SMS_PROVIDER_TOKEN");
  const from = getRequiredSecret("SMS_FROM_NUMBER");
  const message = language === "ar" ? `رمز التحقق الخاص بك في Synly هو ${otp}. تنتهي صلاحيته خلال 5 دقائق.` : `Your Synly verification code is ${otp}. It expires in 5 minutes.`;
  const body = new URLSearchParams({ To: phone, From: from, Body: message });
  let response: Response;
  try {
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
  } catch {
    throw new ProviderDeliveryError("SMS", 0, "network_error");
  }
  if (!response.ok) throw new ProviderDeliveryError("SMS", response.status, await providerErrorCode(response));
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
  if (!hasRequiredSecrets(providerSecrets)) return jsonResponse({ error: "Delivery is temporarily unavailable." }, request, 503);
  const buttonSubtype = Deno.env.get("WHATSAPP_OTP_BUTTON_SUB_TYPE")?.trim().toLowerCase();
  if (channel === "whatsapp" && buttonSubtype && buttonSubtype !== "copy_code" && buttonSubtype !== "url") {
    return jsonResponse({ error: "WhatsApp delivery is temporarily unavailable." }, request, 503);
  }

  let captcha: { provider: CaptchaProvider; secret: string } | null;
  let ipLimit: number;
  let ipCooldown: number;
  try {
    captcha = captchaSettings();
    ipLimit = readIntegerSetting("OTP_IP_RATE_LIMIT_PER_HOUR", 30, 1, 1000);
    ipCooldown = readIntegerSetting("OTP_IP_COOLDOWN_SECONDS", 3, 0, 3600);
  } catch {
    console.error("[send-otp] Invalid rate-limit or CAPTCHA configuration");
    return jsonResponse({ error: "Password recovery is temporarily unavailable." }, request, 503);
  }

  const clientIp = getClientIp(request);
  if (!clientIp) return jsonResponse({ error: "Password recovery is temporarily unavailable." }, request, 503);
  const ipHash = await hmacValue(`otp-request-ip:${clientIp}`, getRequiredSecret("OTP_HASH_SECRET"));
  try {
    const admin = createAdminClient();
    const { data: allowed, error } = await admin.rpc("reserve_password_reset_otp_ip", {
      p_ip_hash: ipHash,
      p_max_requests: ipLimit,
      p_cooldown_seconds: ipCooldown,
    });
    if (error) throw new Error("IP rate-limit reservation failed");
    if (!allowed) return jsonResponse({ error: "Too many requests. Please try again later.", code: "rate_limited", retryAfter: 60 }, request, 429, { "Retry-After": "60" });
  } catch {
    console.error("[send-otp] IP rate-limit reservation failed");
    return jsonResponse({ error: "Password recovery is temporarily unavailable.", code: "service_unavailable" }, request, 503);
  }

  if (captcha) {
    const captchaToken = typeof payload?.captchaToken === "string" ? payload.captchaToken.trim() : "";
    if (!captchaToken || captchaToken.length > 4096) return jsonResponse({ error: "Complete the security check and try again.", code: "captcha_required" }, request, 403);
    try {
      if (!await verifyCaptchaToken(captcha.provider, captcha.secret, captchaToken, clientIp)) {
        return jsonResponse({ error: "Complete the security check and try again.", code: "captcha_invalid" }, request, 403);
      }
    } catch {
      console.error("[send-otp] CAPTCHA verification unavailable", { provider: captcha.provider });
      return jsonResponse({ error: "Password recovery is temporarily unavailable.", code: "service_unavailable" }, request, 503);
    }
  }

  try {
    const admin = createAdminClient();
    const { data: reserved, error: limitError } = await admin.rpc("reserve_password_reset_otp", { p_phone_e164: phone });
    if (limitError) throw new Error("Phone rate-limit reservation failed");
    if (!reserved) return jsonResponse({ error: "Please wait before requesting another code.", code: "rate_limited", retryAfter: 60 }, request, 429, { "Retry-After": "60" });
  } catch {
    console.error("[send-otp] Phone rate-limit reservation failed");
    return jsonResponse({ error: "Password recovery is temporarily unavailable.", code: "service_unavailable" }, request, 503);
  }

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
    } catch (error) {
      if (error instanceof ProviderDeliveryError) {
        console.error("[send-otp] Provider delivery failed", { provider: error.provider, status: error.status, code: error.code });
      } else {
        console.error("[send-otp] OTP processing failed");
      }
    }
  })();

  const edgeRuntime = (globalThis as typeof globalThis & { EdgeRuntime?: { waitUntil(promise: Promise<void>): void } }).EdgeRuntime;
  if (edgeRuntime) edgeRuntime.waitUntil(work);
  else void work;

  return jsonResponse(genericResponse, request, 202);
});
