import { beforeEach, describe, expect, it, vi } from "vitest";
import { supabaseMock } from "./helpers/mock-supabase";

vi.mock("../../integrations/supabase/client", async () => {
  const { supabaseMock } = await import("./helpers/mock-supabase");
  return { supabase: supabaseMock };
});

import { OTP_LIFETIME_SECONDS_CLIENT, passwordRecoveryService, RecoveryServiceError } from "../password-recovery-service";

interface FakeResponse {
  status: number;
  headers: { get: (name: string) => string | null };
  clone: () => { json: () => Promise<unknown> };
}

function errorResponse(status: number, payload: unknown, retryAfter?: string | null): FakeResponse {
  return {
    status,
    headers: {
      get: (name) => (name.toLowerCase() === "retry-after" ? (retryAfter ?? null) : null),
    },
    clone: () => ({ json: async () => payload }),
  };
}

beforeEach(() => {
  supabaseMock.reset();
});

describe("passwordRecoveryService.requestOtp", () => {
  it("returns a challenge carrying the client-side OTP lifetime", async () => {
    supabaseMock.setInvoke({ data: {}, error: null });
    const before = Date.now();
    const challenge = await passwordRecoveryService.requestOtp("+201000000000", "sms", "ar");
    const after = Date.now();

    expect(challenge.phone).toBe("+201000000000");
    expect(challenge.channel).toBe("sms");
    expect(challenge.expiresAt).toBeGreaterThanOrEqual(before + OTP_LIFETIME_SECONDS_CLIENT * 1000);
    expect(challenge.expiresAt).toBeLessThanOrEqual(after + OTP_LIFETIME_SECONDS_CLIENT * 1000);
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith("send-otp", {
      body: { phone: "+201000000000", channel: "sms", language: "ar" },
    });
  });

  it("includes captchaToken when provided", async () => {
    supabaseMock.setInvoke({ data: {}, error: null });
    await passwordRecoveryService.requestOtp("+201000000000", "whatsapp", "en", "captcha-token");
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith("send-otp", {
      body: { phone: "+201000000000", channel: "whatsapp", language: "en", captchaToken: "captcha-token" },
    });
  });

  it("omits captchaToken when not provided", async () => {
    supabaseMock.setInvoke({ data: {}, error: null });
    await passwordRecoveryService.requestOtp("+201000000000", "sms", "en");
    const body = (supabaseMock.functions.invoke as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as { body: Record<string, unknown> };
    expect(body.body).not.toHaveProperty("captchaToken");
  });

  it("maps an edge-function error with a payload into RecoveryServiceError", async () => {
    supabaseMock.setInvoke({
      data: null,
      error: { context: errorResponse(429, { error: "Too many requests", code: "RATE_LIMITED" }, "60") },
    });
    await expect(passwordRecoveryService.requestOtp("+201000000000", "sms", "ar")).rejects.toMatchObject({
      name: "RecoveryServiceError",
      status: 429,
      code: "RATE_LIMITED",
      retryAfter: 60,
      message: "Too many requests",
    });
  });

  it("throws RecoveryServiceError with status 0 when no data is returned", async () => {
    supabaseMock.setInvoke({ data: null, error: null });
    await expect(passwordRecoveryService.requestOtp("+201000000000", "sms", "ar")).rejects.toMatchObject({
      name: "RecoveryServiceError",
      status: 0,
      message: "The recovery service returned no response.",
    });
  });

  it("throws RecoveryServiceError when the payload carries an error field", async () => {
    supabaseMock.setInvoke({ data: { error: "Invalid phone number" }, error: null });
    await expect(passwordRecoveryService.requestOtp("+201000000000", "sms", "ar")).rejects.toMatchObject({
      name: "RecoveryServiceError",
      status: 400,
      message: "Invalid phone number",
    });
  });
});

describe("passwordRecoveryService.verifyOtp", () => {
  it("returns the challenge with the reset token", async () => {
    supabaseMock.setInvoke({ data: { resetToken: "tok-123" }, error: null });
    const challenge = await passwordRecoveryService.verifyOtp(
      { phone: "+201000000000", channel: "sms", expiresAt: 1 },
      "123456",
    );
    expect(challenge).toEqual({ phone: "+201000000000", channel: "sms", expiresAt: 1, resetToken: "tok-123" });
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith("verify-otp", {
      body: { phone: "+201000000000", otp: "123456" },
    });
  });

  it("propagates RecoveryServiceError on failure", async () => {
    supabaseMock.setInvoke({
      data: null,
      error: { context: errorResponse(400, { error: "Invalid code", code: "INVALID_OTP" }) },
    });
    await expect(
      passwordRecoveryService.verifyOtp({ phone: "+201000000000", channel: "sms", expiresAt: 1 }, "000000"),
    ).rejects.toBeInstanceOf(RecoveryServiceError);
  });
});

describe("passwordRecoveryService.resetPassword", () => {
  it("requires a verified reset token", async () => {
    await expect(
      passwordRecoveryService.resetPassword({ phone: "+201000000000", channel: "sms", expiresAt: 1 }, "newpass123"),
    ).rejects.toThrow("Verify the code before resetting your password.");
    expect(supabaseMock.functions.invoke).not.toHaveBeenCalled();
    expect(supabaseMock.auth.signOut).not.toHaveBeenCalled();
  });

  it("invokes reset-password and signs out locally on success", async () => {
    supabaseMock.setInvoke({ data: {}, error: null });
    await passwordRecoveryService.resetPassword(
      { phone: "+201000000000", channel: "sms", expiresAt: 1, resetToken: "tok-123" },
      "newpass123",
    );
    expect(supabaseMock.functions.invoke).toHaveBeenCalledWith("reset-password", {
      body: { resetToken: "tok-123", newPassword: "newpass123" },
    });
    expect(supabaseMock.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("propagates errors from the reset edge function", async () => {
    supabaseMock.setInvoke({
      data: null,
      error: { context: errorResponse(500, { error: "Reset failed" }) },
    });
    await expect(
      passwordRecoveryService.resetPassword(
        { phone: "+201000000000", channel: "sms", expiresAt: 1, resetToken: "tok-123" },
        "newpass123",
      ),
    ).rejects.toThrow("Reset failed");
    expect(supabaseMock.auth.signOut).not.toHaveBeenCalled();
  });
});
