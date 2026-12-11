import { describe, expect, it } from "vitest";
import { isRecoveryLink, parseRecoveryParams, validateNewPassword } from "../password-reset";

describe("parseRecoveryParams", () => {
  it("reads a PKCE code from the query string", () => {
    expect(parseRecoveryParams("?code=abc123&type=recovery")).toMatchObject({
      code: "abc123",
      type: "recovery",
      recovery: true,
      error: null,
    });
  });

  it("detects an explicit recovery flag", () => {
    expect(parseRecoveryParams("?recovery=true").recovery).toBe(true);
  });

  it("surfaces Supabase error parameters for expired/used links", () => {
    const params = parseRecoveryParams("?error=access_denied&error_description=Link+expired");
    expect(params.error).toBe("access_denied");
    expect(params.errorDescription).toBe("Link expired");
    expect(params.code).toBeNull();
    expect(isRecoveryLink(params)).toBe(false);
  });

  it("returns empty values for a plain path", () => {
    expect(parseRecoveryParams("")).toEqual({
      code: null,
      type: null,
      recovery: false,
      error: null,
      errorDescription: null,
    });
  });
});

describe("validateNewPassword", () => {
  it("accepts a strong, matching password", () => {
    expect(validateNewPassword("StrongPass123!", "StrongPass123!")).toEqual({ valid: true, reason: null });
  });

  it("rejects a password that is too short", () => {
    expect(validateNewPassword("Ab1!abc", "Ab1!abc")).toEqual({ valid: false, reason: "policy" });
  });

  it("rejects a password missing character classes", () => {
    expect(validateNewPassword("onlylowercase", "onlylowercase")).toEqual({ valid: false, reason: "policy" });
  });

  it("rejects mismatched confirmations before the policy check", () => {
    expect(validateNewPassword("StrongPass123!", "StrongPass123?")).toEqual({ valid: false, reason: "mismatch" });
  });

  it("rejects an empty password", () => {
    expect(validateNewPassword("", "")).toEqual({ valid: false, reason: "policy" });
  });
});