import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { translations } from "../translations";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SRC_DIR = join(ROOT, "src");

/** Recursively collects .ts/.tsx source files under a directory. */
function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") continue;
      out.push(...collectSourceFiles(full));
    } else if (entry.isFile()) {
      const ext = extname(entry.name);
      if (ext === ".ts" || ext === ".tsx") out.push(full);
    }
  }
  return out;
}

const isTestFile = (file: string): boolean => /\.(test|spec)\.tsx?$/.test(file) || file.split(/[\\/]/).includes("__tests__");
const isTranslationsData = (file: string): boolean => file.split(/[\\/]/).includes("translations");

/**
 * Matches a translation call whose first argument is a static string literal
 * (single/double-quoted or a non-interpolated template literal). Dynamic first
 * arguments (expressions, `obj[key]`, template literals with `${...}`) and
 * concatenations are intentionally NOT matched, so the scan never false-fails.
 */
const STATIC_T_CALL = /(?<![.\w$])t\s*\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)\s*(?=[,)])/g;

function literalToKey(literal: string): string | null {
  if (literal.startsWith("`")) {
    return literal.includes("${") ? null : literal.slice(1, -1);
  }
  return literal.slice(1, -1).replace(/\\(["'\\])/g, "$1");
}

function scanStaticKeys(): { keys: Set<string>; missing: Array<{ file: string; key: string }> } {
  const keys = new Set<string>();
  const missing: Array<{ file: string; key: string }> = [];
  const en = translations.en;
  const ar = translations.ar;
  const has = (dict: Record<string, string>, key: string): boolean => Object.prototype.hasOwnProperty.call(dict, key);

  for (const file of collectSourceFiles(SRC_DIR)) {
    if (isTestFile(file) || isTranslationsData(file)) continue;
    const contents = readFileSync(file, "utf8");
    for (const match of contents.matchAll(STATIC_T_CALL)) {
      const key = literalToKey(match[1] ?? "");
      if (key === null || key === "") continue;
      keys.add(key);
      if (!has(en, key) || !has(ar, key)) {
        missing.push({ file: file.replace(`${SRC_DIR}${join(".", "")}`, "src"), key });
      }
    }
  }
  return { keys, missing };
}

describe("translations EN/AR parity (A6)", () => {
  it("has identical key sets in EN and AR", () => {
    const enKeys = new Set(Object.keys(translations.en));
    const arKeys = new Set(Object.keys(translations.ar));
    const missingInAr = [...enKeys].filter((key) => !arKeys.has(key));
    const missingInEn = [...arKeys].filter((key) => !enKeys.has(key));
    expect(missingInAr, `keys present in EN but missing from AR: ${missingInAr.join(", ")}`).toEqual([]);
    expect(missingInEn, `keys present in AR but missing from EN: ${missingInEn.join(", ")}`).toEqual([]);
  });

  it("resolves every static t(\"...\") key in both EN and AR", () => {
    const { missing } = scanStaticKeys();
    expect(
      missing,
      `missing translation keys (EN or AR): ${missing.map((item) => `${item.key} (${item.file})`).join(", ")}`,
    ).toEqual([]);
  });
});