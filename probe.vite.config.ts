import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

// Temporary probe build: mounts the real MapLibreMap under the production CSP.
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  optimizeDeps: { exclude: ["maplibre-gl"] },
  build: {
    outDir: "probe-dist",
    emptyOutDir: true,
    rollupOptions: { input: { probe: "probe-run.html" } },
  },
});