import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Unit tests only; Playwright specs live in e2e-tests/ and are excluded.
    include: ["src/**/*.test.ts", "supabase/**/*.test.ts", "cloudflare/**/*.test.ts"],
    exclude: ["e2e-tests/**", "**/node_modules/**", "**/dist/**"],
  },
});
