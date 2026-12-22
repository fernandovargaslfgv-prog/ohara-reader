import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath, URL } from "node:url";
import lightTheme from "./scripts/light-theme.mjs";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const bff = env.OHARA_BFF_ORIGIN || "http://127.0.0.1:3033";
  const allowedHosts = (env.OHARA_ALLOWED_FRONTEND_HOSTS || "")
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean);

  return {
    plugins: [react(), tailwindcss()],
    css: { postcss: { plugins: [lightTheme()] } },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
    server: {
      host: "0.0.0.0",
      port: 3011,
      strictPort: true,
      allowedHosts,
      proxy: {
        "/api": { target: bff, changeOrigin: false },
      },
    },
  };
});
