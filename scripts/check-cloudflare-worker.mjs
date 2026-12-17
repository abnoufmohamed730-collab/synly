// scripts/check-cloudflare-worker.mjs
// B2: run `wrangler deploy --dry-run` inside cloudflare/synly-geo-edge to
// validate worker bundling + configuration WITHOUT deploying. Uses npx wrangler
// (fetched on first run; no local install required).
//
// Local (tooling unavailable / offline): clean-skip with a notice unless
// FORCE_WORKER_CHECK=1. CI: runs it unconditionally so the dry-run ENFORCES
// (non-zero exit on bundling/config errors).
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const isWin = process.platform === "win32";
const workerDir = resolve(root, "cloudflare/synly-geo-edge");
const force = process.env.FORCE_WORKER_CHECK === "1";

// Probe that wrangler can actually run (npx may fail when offline).
const probe = spawnSync("npx", ["--yes", "wrangler", "--version"], { stdio: "ignore", shell: isWin });
if (probe.status !== 0) {
  if (force) {
    console.error("::error::wrangler unavailable but FORCE_WORKER_CHECK=1.");
    process.exit(1);
  }
  console.log("[verify:worker] wrangler unavailable (offline/tooling) — skipping dry-run locally. CI enforces via the edge-and-worker-verify job. Set FORCE_WORKER_CHECK=1 to fail instead.");
  process.exit(0);
}

const result = spawnSync("npx", ["--yes", "wrangler", "deploy", "--dry-run"], { cwd: workerDir, stdio: "inherit", shell: isWin });
if (result.status !== 0) {
  console.error("::error::wrangler deploy --dry-run failed (worker bundling/config).");
  process.exit(result.status ?? 1);
}
console.log("[verify:worker] wrangler deploy --dry-run passed (no live deploy).");
process.exit(0);
