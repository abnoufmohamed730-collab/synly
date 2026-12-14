import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "dist",
      "/dist-probe/",
      "/dist-probe-worker/",
      "/probe-dist/",
      "/probe-worker/",
      "/probe*",
      "/debug-*.html",
      "/phase1-dark.png",
      "/scratch-map-*.mjs",
      "/vite.probe.config.ts",
      "/e2e-tests/probe.spec.ts",
      "e2e-tests/fixtures/dyad/dyad-test.ts",
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
);
