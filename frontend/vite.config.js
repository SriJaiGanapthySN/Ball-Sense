import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // The Dream XI worker lazy-loads one JSON file per competition, which needs code-splitting (not possible in iife workers).
  worker: { format: "es" },
  server: {
    port: 5173,
    watch: { usePolling: true, interval: 750 },
    proxy: {
      "/api": { target: process.env.VITE_API_PROXY_TARGET || "http://localhost:8000", ws: true },
    },
  },
});
