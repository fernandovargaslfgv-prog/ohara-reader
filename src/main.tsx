import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import { applyAppearance } from "@/services/preferences/app";
import "@/app/globals.css";
import "@/app/design-system.css";
import "@/app/mangaplus-inspired.css";
import "@/app/mobile-product-polish.css";
import "@/app/mockup-experience.css";
import "@/app/android-first.css";
import "@/app/reader-mobile.css";
import "@/app/universal.css";
import "@/app/light.css";
import App from "./App";

applyAppearance()
const root = document.getElementById("root");
if (!root) throw new Error("Missing app root");
createRoot(root).render(<StrictMode><App /></StrictMode>);

if (!(window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/offline-worker.js", { scope: "/" }).catch(() => undefined); });
}
