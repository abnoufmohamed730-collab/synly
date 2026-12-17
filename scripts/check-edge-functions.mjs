// scripts/check-edge-functions.mjs
// B2: type-check every Supabase Edge Function entrypoint (and the shared
// helpers) with `deno check` for the Deno/Edge runtime.
//
// Local (no deno on PATH): clean-skip with a notice unless FORCE_DENO_CHECK=1.
// CI: install deno (denoland/setup-deno) then run `pnpm verify:functions` so
// the check ENFORCES (non-zero exit on any type error).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const isWin = process.platform === "win32";
const targets = [
  "supabase/functions/send-otp/index.ts",
  "supabase/functions/verify-otp/index.ts",
  "supabase/functions/reset-password/index.ts",
  "supabase/functions/delete-account/index.ts",
  "supabase/functions/cleanup-verification-docs/index.ts",
  "supabase/functions/send-email/index.ts",
  "supabase/functions/send-email/validation.ts",
  "supabase/functions/_shared/http.ts",
];

const hasDeno = spawnSync("deno", ["--version"], { stdio: "ignore", shell: isWin }).status === 0;
const force = process.env.FORCE_DENO_CHECK === "1";

if (!hasDeno) {
  if (force) {
    console.error("::error::deno not found but FORCE_DENO_CHECK=1.");
    process.exit(1);
  }
  console.log("[verify:functions] deno not found — skipping local type-check (install deno, or let CI enforce via the edge-and-worker-verify job). Set FORCE_DENO_CHECK=1 to fail instead.");
  process.exit(0);
}

let failed = 0;
for (const target of targets) {
  const abs = resolve(root, target);
  if (!existsSync(abs)) {
    console.error(`::error::missing Edge Function entrypoint: ${target}`);
    failed = 1;
    continue;
  }
  const result = spawnSync("deno", ["check", target], { cwd: root, stdio: "inherit", shell: isWin });
  if (result.status !== 0) {
    console.error(`::error::deno check failed: ${target}`);
    failed = 1;
  }
}

if (failed === 0) console.log(`[verify:functions] deno check passed for ${targets.length} files.`);
process.exit(failed);
