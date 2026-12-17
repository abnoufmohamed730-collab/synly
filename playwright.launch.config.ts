import { defineConfig } from "@playwright/test";
import base from "./playwright-dyad.config.ts";

// Temporary isolated runner: unique port/outputDir and Vite command-lock bypass,
// so it never collides with a dev server or another E2E run in this workspace.
export default defineConfig({
  ...base,
  testDir: "./e2e-tests",
  outputDir: "test-results/launch",
  reporter: [["list"]],
  use: {
    ...base.use,
    baseURL: "http://127.0.0.1:4181",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm exec vite --host 127.0.0.1 --port 4181 --strictPort --bypass-lock",
    url: "http://127.0.0.1:4181",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});