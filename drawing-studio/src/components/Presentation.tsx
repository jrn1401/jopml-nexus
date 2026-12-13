// Präsentationsmodus: Seiten (Frames) nacheinander, sonst die ganze Zeichnung. Pfeiltasten/Tippen, Esc beendet.
import { useEffect, useMemo, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { frames } from "../lib/scene.ts";
import { IconButton } from "./ui.tsx";

export function Presentation({ api, onExit }: { api: ExcalidrawImperativeAPI; onExit: () => void }) {
  const pages = useMemo(() => [...frames(api)].sort((a, b) => a.y - b.y || a.x - b.x), [api]);
  const [i, setI] = useState(0);
  const n = Math.max(1, pages.length);
  useEffect(() => {
    const f = pages[i];
    api.scrollToContent(f ?? undefined, { fitToViewport: true, viewportZoomFactor: 0.95, animate: true });
  }, [i, pages, api]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onExit(); }
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); e.stopPropagation(); setI((x) => Math.min(n - 1, x + 1)); }
      if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); setI((x) => Math.max(0, x - 1)); }
    };
    window.addEventListener("keydown", key, true);
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => { window.removeEventListener("keydown", key, true); if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, [n, onExit]);
  return (
    <div className="ds-present-bar" role="toolbar" aria-label="Präsentation">
      <IconButton label="Zurück" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0}><ChevronLeft size={20} /></IconButton>
      <span>{pages.length ? `${i + 1} / ${n} · ${(pages[i] as { name?: string | null }).name ?? ""}` : "Gesamte Zeichnung"}</span>
      <IconButton label="Weiter" onClick={() => setI(Math.min(n - 1, i + 1))} disabled={i >= n - 1}><ChevronRight size={20} /></IconButton>
      <IconButton label="Präsentation beenden (Esc)" onClick={onExit}><X size={20} /></IconButton>
    </div>
  );
}
