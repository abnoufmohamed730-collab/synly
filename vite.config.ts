import { defineConfig, loadEnv } from "vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  if (mode === "production") {
    const required = ["VITE_SUPABASE_URL", "VITE_SUPABASE_PUBLISHABLE_KEY", "VITE_MAP_TILE_URL"];
    const missing = required.filter((key) => !env[key]?.trim());
    if (missing.length) throw new Error(`Production build requires: ${missing.join(", ")}`);
  }

  return {
    server: { host: "::", port: 8080 },
    plugins: [react(), ...(mode === "development" ? [dyadComponentTagger()] : [])],
    resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
    // MapLibre's worker must be served from source in dev; pre-bundling it
    // breaks the worker URL and leaves the map canvas uninitialized.
    optimizeDeps: { exclude: ["maplibre-gl"] },
  };
});
