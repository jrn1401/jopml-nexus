import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@excalidraw/excalidraw/index.css";
import "./styles.css";
import { App } from "./App.tsx";
import { isDesktop } from "./lib/platform.ts";

if (!isDesktop() && "serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost") && import.meta.env.PROD) {
  navigator.serviceWorker.register("sw.js", { scope: "./" }).then((reg) => {
    reg.update().catch(() => {});
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w?.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) w.postMessage("skipWaiting"); });
    });
  }).catch(() => {});
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
