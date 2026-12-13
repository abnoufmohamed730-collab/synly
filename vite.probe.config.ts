import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

const isWorker = process.env.PROBE_INPUT === "worker";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  build: {
    outDir: isWorker ? "dist-probe-worker" : "dist-probe",
    emptyOutDir: true,
    rollupOptions: {
      input: { probe: path.resolve(__dirname, isWorker ? "probe-worker.html" : "probe.html") },
    },
  },
});
