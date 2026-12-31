import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { bingoPreviews } from "./scripts/bingoPreviews.js";

export default defineConfig({
  plugins: [react(), bingoPreviews()],
  // The Dream XI worker lazy-loads one JSON file per competition, which needs code-splitting (not possible in iife workers).
  worker: { format: "es" },
  build: {
    // Dream XI competition data is lazy-loaded per competition and is intentionally large.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // Long-lived vendor chunk: app deploys don't invalidate the cached React runtime.
        manualChunks(id) {
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "react-vendor";
        },
      },
    },
  },
  server: {
    port: 5173,
    watch: { usePolling: true, interval: 750 },
    proxy: {
      "/api": { target: process.env.VITE_API_PROXY_TARGET || "http://localhost:8000", ws: true },
    },
  },
});
