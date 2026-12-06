import { defineConfig } from "@playwright/test";

const previewMode = Boolean(process.env.DYAD_TEST_BASE_URL || process.env.DYAD_PREVIEW_CDP_ENDPOINT);
const baseURL = process.env.DYAD_TEST_BASE_URL || "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./e2e-tests",
  testIgnore: process.env.CI ? ["e2e-tests/phase1-phase2-live.spec.ts"] : [],
  workers: process.env.CI ? 2 : 1,
  fullyParallel: false,
  reporter: process.env.CI ? "list" : [["json", { outputFile: "test-results/results.json" }]],
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  use: {
    baseURL,
    launchOptions: { headless: true, slowMo: Number(process.env.DYAD_TEST_SLOW_MO) || 0 },
    screenshot: process.env.DYAD_PREVIEW_CDP_ENDPOINT ? "off" : "only-on-failure",
    trace: process.env.DYAD_PREVIEW_CDP_ENDPOINT ? "off" : "retain-on-failure",
  },
  webServer: previewMode ? undefined : {
    command: "pnpm exec vite --host 127.0.0.1 --port 4173",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
