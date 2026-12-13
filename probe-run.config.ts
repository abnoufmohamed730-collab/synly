import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /probe-run\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  use: { headless: true, viewport: { width: 1280, height: 800 } },
  reporter: [["line"]],
  webServer: {
    command: "node probe-server.js",
    url: "http://127.0.0.1:4180/probe-run.html",
    reuseExistingServer: false,
    timeout: 30_000,
  },
});