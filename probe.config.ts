import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e-tests",
  testMatch: /probe\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  use: { headless: true, viewport: { width: 1280, height: 800 } },
  reporter: [["line"]],
  webServer: {
    command: "python3 -m http.server 4176 --directory dist-probe",
    url: "http://127.0.0.1:4176/probe.html",
    reuseExistingServer: false,
    timeout: 30000,
  },
});
