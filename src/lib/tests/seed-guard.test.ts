import { describe, expect, it } from "vitest";
import { evaluateSeedGuard } from "../../../scripts/seed-guard";

const LOCAL = "http://127.0.0.1:54321";
const TEST_SUPABASE = "https://abcdefghijklmnopqrst.supabase.co"; // 20-char ref
const PROD_LIKE = "https://zzyxyxprodproject01.supabase.co";

describe("E2E seed target guard (A7)", () => {
  it("rejects when the opt-in flag is missing", () => {
    const result = evaluateSeedGuard({ url: LOCAL });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/opt-in/i);
  });

  it("rejects when no target URL is provided", () => {
    const result = evaluateSeedGuard({ allowOptIn: "true" });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/missing SUPABASE_URL/i);
  });

  it("rejects a production-blocked target even with opt-in", () => {
    const result = evaluateSeedGuard({
      url: PROD_LIKE,
      allowOptIn: "true",
      productionBlocklist: ["zzyxyxprodproject01"],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/production|blocked/i);
  });

  it("rejects a non-local target that is not allowlisted (fails closed)", () => {
    const result = evaluateSeedGuard({ url: TEST_SUPABASE, allowOptIn: "true" });
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/not allowlisted/i);
  });

  it("accepts a local test URL with opt-in", () => {
    const result = evaluateSeedGuard({ url: LOCAL, allowOptIn: "true" });
    expect(result.ok).toBe(true);
  });

  it("accepts an allowlisted non-local test project with opt-in", () => {
    const result = evaluateSeedGuard({
      url: TEST_SUPABASE,
      allowOptIn: "true",
      allowedProjectRefs: ["abcdefghijklmnopqrst"],
    });
    expect(result.ok).toBe(true);
  });

  it("accepts an explicit non-local override with opt-in", () => {
    const result = evaluateSeedGuard({
      url: TEST_SUPABASE,
      allowOptIn: "true",
      allowNonLocal: "true",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects a non-local target even with opt-in when the host is blocked", () => {
    const result = evaluateSeedGuard({
      url: "https://example.com",
      allowOptIn: "true",
      productionBlocklist: ["example.com"],
    });
    expect(result.ok).toBe(false);
  });
});