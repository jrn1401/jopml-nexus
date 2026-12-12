// Export und Import: PNG, SVG, PDF, natives Format, Excalidraw, strukturiertes JSON für Claude, Zwischenablage.
import { exportToBlob, exportToSvg, serializeAsJSON, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawFrameLikeElement } from "@excalidraw/excalidraw/element/types";
import type { BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { buildPdf } from "../core/pdf.ts";
import { toDiagram, validateDiagram, toSkeleton, type RawElement } from "../core/structured.ts";
import { parseNativeOrExcalidraw, toNativeFile, type DrawingContent, type DrawingDoc, NATIVE_EXT } from "../core/doc.ts";
import { exportable, frames } from "./scene.ts";
import { safeName, saveFile } from "./platform.ts";

type Api = ExcalidrawImperativeAPI;
export interface ExportOptions { selectionOnly?: boolean; background?: boolean; dark?: boolean; scale?: number; padding?: number; }

function pick(api: Api, o: ExportOptions) {
  const st = api.getAppState();
  let els = exportable(api.getSceneElements());
  if (o.selectionOnly) {
    const ids = st.selectedElementIds;
    const sel = new Set(els.filter((e) => ids[e.id]).map((e) => e.id));
    for (const e of els) if (e.type === "text" && (e as { containerId?: string }).containerId && sel.has((e as { containerId: string }).containerId)) sel.add(e.id);
    if (sel.size) els = els.filter((e) => sel.has(e.id));
  }
  return {
    elements: els as never,
    files: api.getFiles(),
    appState: { exportBackground: o.background ?? true, exportWithDarkMode: o.dark ?? false, viewBackgroundColor: st.viewBackgroundColor, exportScale: o.scale ?? 2, exportEmbedScene: false },
    exportPadding: o.padding ?? 24,
  };
}

export async function pngBlob(api: Api, o: ExportOptions = {}, frame?: ExcalidrawFrameLikeElement): Promise<Blob> {
  const p = pick(api, o);
  return exportToBlob({ ...p, mimeType: "image/png", exportingFrame: frame ?? null, getDimensions: (w: number, h: number) => ({ width: w * (o.scale ?? 2), height: h * (o.scale ?? 2), scale: o.scale ?? 2 }) });
}

export async function svgString(api: Api, o: ExportOptions = {}): Promise<string> {
  const p = pick(api, o);
  const svg = await exportToSvg({ ...p, appState: { ...p.appState, exportScale: 1 } });
  return new XMLSerializer().serializeToString(svg);
}

/** PDF: jede Seite (Frame) wird eine PDF-Seite; ohne Frames eine Seite mit allem. */
export async function pdfBlob(api: Api, title: string, o: ExportOptions = {}): Promise<Blob> {
  const fs = o.selectionOnly ? [] : frames(api);
  const pages: { jpeg: Uint8Array; width: number; height: number }[] = [];
  const targets: (ExcalidrawFrameLikeElement | undefined)[] = fs.length ? (fs as ExcalidrawFrameLikeElement[]) : [undefined];
  for (const f of targets) {
    const p = pick(api, { ...o, background: true });
    const scale = o.scale ?? 2;
    const blob = await exportToBlob({ ...p, mimeType: "image/jpeg", quality: 0.92, exportingFrame: f ?? null, getDimensions: (w: number, h: number) => ({ width: w * scale, height: h * scale, scale }) });
    const bmp = await blobSize(blob);
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: bmp.width, height: bmp.height });
  }
  return new Blob([buildPdf(pages, { title }) as BlobPart], { type: "application/pdf" });
}

async function blobSize(b: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === "function") { const i = await createImageBitmap(b); const r = { width: i.width, height: i.height }; i.close(); return r; }
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res({ width: img.naturalWidth, height: img.naturalHeight }); img.onerror = rej; img.src = URL.createObjectURL(b); });
}

export function excalidrawJson(api: Api): string {
  return serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
}

export function structuredJson(api: Api, doc: DrawingDoc, o: ExportOptions = {}): string {
  const p = pick(api, o);
  const d = toDiagram(p.elements as unknown as RawElement[], {
    id: doc.id, title: doc.title, project: doc.projectName, createdAt: doc.createdAt, updatedAt: doc.updatedAt,
    layers: doc.content.meta.layers, background: api.getAppState().viewBackgroundColor, theme: api.getAppState().theme, grid: api.getAppState().gridModeEnabled,
  });
  return JSON.stringify(d, null, 2);
}

/** Text für Claude: kurze Erklärung, Gliederung und das strukturierte JSON in einem Block. */
export function claudeBriefing(api: Api, doc: DrawingDoc, o: ExportOptions = {}): string {
  const json = structuredJson(api, doc, o);
  const d = JSON.parse(json);
  return [
    `# Zeichnung „${doc.title}“ (Nexus Drawing Studio)`,
    "",
    "Format: nexus-diagram v1 – Elemente mit Position (x, y, width, height in px, Ursprung oben links), Beschriftung (label),",
    "Verbindungen (from → to, routing: straight | curved | orthogonal), Gruppen, Ebenen und Seiten.",
    "",
    "## Gliederung",
    "```",
    d.summary?.outline || "(keine Verbindungen)",
    "```",
    "",
    "## Vollständige Struktur",
    "```json",
    json,
    "```",
  ].join("\n");
}

export async function downloadAs(api: Api, doc: DrawingDoc, kind: "png" | "svg" | "pdf" | "native" | "excalidraw" | "json" | "md", o: ExportOptions = {}): Promise<boolean> {
  const name = safeName(doc.title);
  switch (kind) {
    case "png": return saveFile(`${name}.png`, await pngBlob(api, o), "image/png");
    case "svg": return saveFile(`${name}.svg`, await svgString(api, o), "image/svg+xml");
    case "pdf": return saveFile(`${name}.pdf`, await pdfBlob(api, doc.title, o), "application/pdf");
    case "native": return saveFile(`${name}${NATIVE_EXT}`, JSON.stringify(toNativeFile(doc)), "application/json");
    case "excalidraw": return saveFile(`${name}.excalidraw`, excalidrawJson(api), "application/json");
    case "json": return saveFile(`${name}.nexus-diagram.json`, structuredJson(api, doc, o), "application/json");
    case "md": return saveFile(`${name} – für Claude.md`, claudeBriefing(api, doc, o), "text/markdown");
  }
}

/** In die Zwischenablage. Safari verlangt, dass ClipboardItem synchron im Klick entsteht → Promise übergeben. */
export async function copyToClipboard(api: Api, doc: DrawingDoc, kind: "png" | "svg" | "json" | "md", o: ExportOptions = {}) {
  if (kind === "png") {
    if (typeof ClipboardItem === "undefined") throw new Error("Bilder kopieren wird von diesem Browser nicht unterstützt – bitte als PNG exportieren.");
    await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob(api, o) })]);
    return;
  }
  const text = kind === "svg" ? await svgString(api, o) : kind === "json" ? structuredJson(api, doc, o) : claudeBriefing(api, doc, o);
  await navigator.clipboard.writeText(text);
}

export interface ImportResult { kind: "scene" | "diagram" | "image"; title?: string; content?: DrawingContent; elements?: ExcalidrawElement[]; files?: BinaryFiles; warnings?: string[]; }

/** Datei lesen: .nexusdraw, .excalidraw, nexus-diagram-JSON oder Bild */
export async function readImport(file: File): Promise<ImportResult> {
  if (file.type.startsWith("image/") && !file.name.endsWith(".svg")) return { kind: "image" };
  const text = await file.text();
  if (file.name.endsWith(".svg") || text.trimStart().startsWith("<svg") || text.trimStart().startsWith("<?xml")) return { kind: "image" };
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error(`„${file.name}“ ist keine gültige JSON-Datei.`); }
  return importJson(json);
}

export function importJson(json: unknown): ImportResult {
  const j = json as Record<string, unknown>;
  if (j && j.format === "nexus-diagram") {
    const v = validateDiagram(j);
    if (!v.ok) throw new Error(`Diagramm ungültig:\n${v.errors.slice(0, 8).join("\n")}`);
    const els = convertToExcalidrawElements(toSkeleton(v.diagram) as never, { regenerateIds: false }) as ExcalidrawElement[];
    return { kind: "diagram", title: (j.document as { title?: string } | undefined)?.title, elements: els };
  }
  if (j && !j.type && Array.isArray(j.elements)) {
    // reines Elemente-Objekt ohne Kopf: als nexus-diagram behandeln, falls es danach aussieht
    const v = validateDiagram(j);
    if (v.ok) return { kind: "diagram", elements: convertToExcalidrawElements(toSkeleton(v.diagram) as never) as ExcalidrawElement[] };
  }
  const r = parseNativeOrExcalidraw(json);
  return { kind: "scene", title: r.title, content: r.content };
}

/** Datei als Bild-Element einfügen (Excalidraw verkleinert große Bilder selbst). */
export async function fileToDataURL(file: File | Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
}

export async function thumbnail(api: Api): Promise<string | null> {
  const els = exportable(api.getSceneElements());
  if (!els.length) return null;
  try {
    const blob = await exportToBlob({ elements: els as never, files: api.getFiles(), appState: { exportBackground: true, viewBackgroundColor: api.getAppState().viewBackgroundColor, exportWithDarkMode: false }, mimeType: "image/webp", quality: 0.7, maxWidthOrHeight: 360, exportPadding: 16 });
    const url = await fileToDataURL(blob);
    return url.length < 280_000 ? url : null;
  } catch { return null; }
}
