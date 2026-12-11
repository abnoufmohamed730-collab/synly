import { isPasswordPolicyValid } from "./password-policy";

export interface RecoveryParams {
  code: string | null;
  type: string | null;
  recovery: boolean;
  error: string | null;
  errorDescription: string | null;
}

export interface NewPasswordValidation {
  valid: boolean;
  reason: "policy" | "mismatch" | null;
}

/**
 * Reads the query/fragment parameters Supabase appends to the redirect URL
 * (`?code=...` for PKCE, `#access_token=...&type=recovery` for implicit links,
 * or `?error=...` when the link expired/was already used).
 */
export function parseRecoveryParams(search: string): RecoveryParams {
  const params = new URLSearchParams(search);
  return {
    code: params.get("code"),
    type: params.get("type"),
    recovery: params.get("recovery") === "true" || params.get("type") === "recovery",
    error: params.get("error"),
    errorDescription: params.get("error_description"),
  };
}

export function isRecoveryLink(params: Pick<RecoveryParams, "type" | "recovery">): boolean {
  return params.recovery || params.type === "recovery";
}

export function validateNewPassword(password: string, confirmation: string): NewPasswordValidation {
  if (!isPasswordPolicyValid(password)) return { valid: false, reason: "policy" };
  if (password !== confirmation) return { valid: false, reason: "mismatch" };
  return { valid: true, reason: null };
}