import { useCallback, useEffect, useState } from "react";
import {
  OTP_LIFETIME_SECONDS_CLIENT,
  passwordRecoveryService,
  RecoveryServiceError,
  type DeliveryChannel,
  type OtpChallenge,
} from "../services/password-recovery-service";
import { isPasswordPolicyValid } from "../lib/password-policy";
import { normalizeE164 } from "../lib/phone";

export type RecoveryStep = "phone" | "otp" | "password" | "complete";

type RecoveryError = "phone-invalid" | "otp-invalid" | "otp-expired" | "password-mismatch" | "password-too-short" | "request-failed" | "rate-limited" | "service-unavailable";

export function usePasswordRecovery() {
  const [step, setStep] = useState<RecoveryStep>("phone");
  const [phone, setPhone] = useState("+20");
  const [channel, setChannel] = useState<DeliveryChannel>("whatsapp");
  const [challenge, setChallenge] = useState<OtpChallenge | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(OTP_LIFETIME_SECONDS_CLIENT);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<RecoveryError | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => setCooldownSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSeconds]);

  useEffect(() => {
    if (step !== "otp" || remainingSeconds <= 0) return;
    const timer = window.setInterval(() => setRemainingSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [step, remainingSeconds]);

  const requestCode = useCallback(async (nextChannel = channel, language: "ar" | "en" = "en", captchaToken?: string) => {
    if (cooldownSeconds > 0) return null;
    const normalizedPhone = normalizeE164(phone);
    if (!normalizedPhone) {
      setError("phone-invalid");
      return null;
    }
    setLoading(true);
    setError(null);
    try {
      const nextChallenge = await passwordRecoveryService.requestOtp(normalizedPhone, nextChannel, language, captchaToken);
      setChallenge(nextChallenge);
      setChannel(nextChannel);
      setRemainingSeconds(OTP_LIFETIME_SECONDS_CLIENT);
      setStep("otp");
      return nextChallenge;
    } catch (cause) {
      if (cause instanceof RecoveryServiceError && cause.status === 429) {
        setCooldownSeconds(Math.max(1, cause.retryAfter));
        setError("rate-limited");
      } else if (cause instanceof RecoveryServiceError && cause.status === 503) {
        setError("service-unavailable");
      } else if (cause instanceof RecoveryServiceError && cause.status === 400) {
        setError("phone-invalid");
      } else {
        setError("request-failed");
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, [channel, cooldownSeconds, phone]);

  const verifyCode = useCallback(async (code: string) => {
    if (!challenge) return false;
    setLoading(true);
    setError(null);
    try {
      setChallenge(await passwordRecoveryService.verifyOtp(challenge, code));
      setStep("password");
      return true;
    } catch (cause) {
      if (cause instanceof RecoveryServiceError && cause.status === 503) setError("service-unavailable");
      else setError(remainingSeconds <= 0 ? "otp-expired" : "otp-invalid");
      return false;
    } finally {
      setLoading(false);
    }
  }, [challenge, remainingSeconds]);

  const resetPassword = useCallback(async (password: string, confirmation: string) => {
    if (!isPasswordPolicyValid(password)) {
      setError("password-too-short");
      return false;
    }
    if (password !== confirmation) {
      setError("password-mismatch");
      return false;
    }
    if (!challenge?.resetToken) return false;
    setLoading(true);
    setError(null);
    try {
      await passwordRecoveryService.resetPassword(challenge, password);
      setStep("complete");
      return true;
    } catch (cause) {
      setError(cause instanceof RecoveryServiceError && cause.status === 503 ? "service-unavailable" : "request-failed");
      return false;
    } finally {
      setLoading(false);
    }
  }, [challenge]);

  return {
    step, phone, setPhone, channel, setChannel, challenge, remainingSeconds, cooldownSeconds, loading, error, setError,
    requestCode, verifyCode, resetPassword,
    backToPhone: () => { setStep("phone"); setError(null); },
  };
}
