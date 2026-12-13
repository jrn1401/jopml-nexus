// Dateien als neue Zeichnung übernehmen (Import-Knopf, Doppelklick in der Desktop-App).
import type { DrawingDoc } from "../core/doc.ts";
import { createDoc, createFromContent, patchDoc } from "./docs.ts";
import { importJson, readImport, type ImportResult } from "./exporters.ts";
import { isDesktop } from "./platform.ts";

const baseName = (n: string) => n.replace(/\.[^.]+$/, "");

/** Legt aus einem Import-Ergebnis eine Zeichnung an. null = kein Zeichnungsformat (z. B. Bild). */
export async function docFromImport(name: string, r: ImportResult): Promise<DrawingDoc | null> {
  if (r.kind === "scene" && r.content) return createFromContent(r.title ?? baseName(name), r.content);
  if (r.kind === "diagram" && r.elements) {
    const d = await createDoc({ title: r.title ?? baseName(name) });
    d.content.elements = r.elements as never;
    return patchDoc(d.id, { content: d.content, elementCount: r.elements.length }, "content");
  }
  return null;
}

export async function importFile(f: File): Promise<DrawingDoc | null> {
  return docFromImport(f.name, await readImport(f));
}

export async function importText(name: string, text: string): Promise<DrawingDoc | null> {
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Error(`„${name}“ ist keine gültige Zeichnungsdatei.`); }
  return docFromImport(name, importJson(json));
}

type OpenedFile = { name: string; content: string };

/** Desktop: per Doppelklick/„Öffnen mit“ übergebene Dateien annehmen (beim Start und später). */
export async function listenDesktopFiles(onOpen: (doc: DrawingDoc) => void, onError: (e: unknown) => void): Promise<() => void> {
  if (!isDesktop()) return () => {};
  const { invoke } = await import("@tauri-apps/api/core");
  const { listen } = await import("@tauri-apps/api/event");
  const handle = async (files: OpenedFile[]) => {
    let last: DrawingDoc | null = null;
    for (const f of files) {
      try { last = (await importText(f.name, f.content)) ?? last; } catch (e) { onError(e); }
    }
    if (last) onOpen(last);
  };
  const un = await listen<OpenedFile[]>("nexus-open-files", (e) => void handle(e.payload));
  await handle(await invoke<OpenedFile[]>("take_open_files"));
  return un;
}
