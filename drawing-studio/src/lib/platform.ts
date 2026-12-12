// Plattform-Unterschiede: Web/iPad (Browser) und Desktop (Tauri).
import type { DrawingDoc } from "../core/doc.ts";
import { NATIVE_EXT, toNativeFile } from "../core/doc.ts";

export const isDesktop = (): boolean => (typeof __DESKTOP__ !== "undefined" && __DESKTOP__) || (typeof window !== "undefined" && !!window.__TAURI_INTERNALS__);
export const isIPad = (): boolean => typeof navigator !== "undefined" && (/iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const isTouch = (): boolean => typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
export const isStandalone = (): boolean => typeof matchMedia !== "undefined" && (matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export function safeName(title: string): string {
  // eslint-disable-next-line no-control-regex -- Steuerzeichen gehören absichtlich nicht in Dateinamen
  return (title || "Zeichnung").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Zeichnung";
}

/** Datei speichern: Desktop mit Speichern-Dialog, im Browser als Download. */
export async function saveFile(name: string, data: Blob | string, mime: string): Promise<boolean> {
  const blob = typeof data === "string" ? new Blob([data], { type: mime }) : data;
  if (isDesktop()) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const ext = name.split(".").pop() ?? "";
    const path = await save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!path) return false;
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    return true;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}

/** Datei öffnen (Dateiauswahl). Funktioniert in Browsern und in der Desktop-App (WebView2). */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = "none";
    input.addEventListener("change", () => { resolve([...(input.files ?? [])]); input.remove(); });
    input.addEventListener("cancel", () => { resolve([]); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

/** Desktop: jede Zeichnung zusätzlich als .nexusdraw im Dokumente-Ordner ablegen (lesbar für Claude/MCP). */
let backupTimer: ReturnType<typeof setTimeout> | null = null;
let backupQueue = new Map<string, DrawingDoc>();
export const DESKTOP_FOLDER = "Nexus Drawing Studio";
export function desktopBackup(doc: DrawingDoc) {
  if (!isDesktop()) return;
  backupQueue.set(doc.id, doc);
  if (backupTimer) return;
  backupTimer = setTimeout(async () => {
    backupTimer = null;
    const q = backupQueue;
    backupQueue = new Map();
    try {
      const { writeTextFile, mkdir, exists } = await import("@tauri-apps/plugin-fs");
      const { BaseDirectory } = await import("@tauri-apps/api/path");
      if (!(await exists(DESKTOP_FOLDER, { baseDir: BaseDirectory.Document }))) await mkdir(DESKTOP_FOLDER, { baseDir: BaseDirectory.Document, recursive: true });
      for (const d of q.values()) {
        const name = `${DESKTOP_FOLDER}/${safeName(d.title)} (${d.id.slice(0, 8)})${NATIVE_EXT}`;
        await writeTextFile(name, JSON.stringify(toNativeFile(d)), { baseDir: BaseDirectory.Document });
      }
    } catch (e) {
      console.warn("Desktop-Sicherung fehlgeschlagen", e);
    }
  }, 3000);
}

export async function openExternal(url: string) {
  if (isDesktop()) { const { openUrl } = await import("@tauri-apps/plugin-opener"); await openUrl(url); return; }
  window.open(url, "_blank", "noopener");
}

export async function toggleFullscreen() {
  if (isDesktop()) {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
    return;
  }
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  const doc = document as Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => void };
  if (document.fullscreenElement || doc.webkitFullscreenElement) { (document.exitFullscreen ?? doc.webkitExitFullscreen)?.call(document); return; }
  (el.requestFullscreen ?? el.webkitRequestFullscreen)?.call(el);
}
