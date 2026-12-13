// Dokumentmodell von Drawing Studio (gemeinsam für App, Sync, Tests und MCP-Server).
import type { DiagramLayer, RawElement, Skeleton } from "./structured.ts";

export const NATIVE_TYPE = "nexus-drawing";
export const NATIVE_VERSION = 1;
export const NATIVE_EXT = ".nexusdraw";
/** Obergrenze für den Inhalt einer Zeichnung (JSON inkl. eingebetteter Bilder) */
export const MAX_CONTENT_BYTES = 12 * 1024 * 1024;

export interface StoredFile { id: string; mimeType: string; dataURL: string; created: number; }

export interface DrawingContent {
  type: typeof NATIVE_TYPE;
  version: typeof NATIVE_VERSION;
  elements: RawElement[];
  appState: Partial<{
    viewBackgroundColor: string; theme: "light" | "dark"; gridModeEnabled: boolean; gridSize: number; gridStep: number;
    objectsSnapModeEnabled: boolean; scrollX: number; scrollY: number; zoom: number;
  }>;
  files: Record<string, StoredFile>;
  meta: { layers: DiagramLayer[]; activeLayer?: string };
  /** Noch nicht umgewandelte Skelette (z. B. von Claude über MCP angelegt) */
  skeleton?: Skeleton[];
}

export type Role = "owner" | "edit" | "view";

export interface DrawingDoc {
  id: string;
  title: string;
  projectId: string | null;
  projectName: string | null;
  favorite: boolean;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  /** Server-Revision, auf der der lokale Stand beruht (0 = noch nie hochgeladen) */
  rev: number;
  /** lokal geändert, noch nicht hochgeladen */
  dirty: boolean;
  deletedAt: string | null;
  thumb: string | null;
  elementCount: number;
  role: Role;
  ownerId: string | null;
  /** nur lokal (nicht synchronisieren) */
  localOnly: boolean;
  shareToken: string | null;
  content: DrawingContent;
  /** Favorit/Papierkorb/Schlagwörter lokal geändert, noch nicht hochgeladen */
  metaDirty?: boolean;
  /** Stand beim letzten erfolgreichen Abgleich – Basis für Drei-Wege-Zusammenführung */
  baseElements?: RawElement[];
}

export const DEFAULT_LAYER: DiagramLayer = { id: "default", name: "Ebene 1", visible: true, locked: false };

export function emptyContent(): DrawingContent {
  return {
    type: NATIVE_TYPE, version: NATIVE_VERSION, elements: [], files: {},
    appState: { viewBackgroundColor: "#ffffff", gridModeEnabled: false, gridSize: 20, gridStep: 5, objectsSnapModeEnabled: true },
    meta: { layers: [{ ...DEFAULT_LAYER }], activeLayer: "default" },
  };
}

export function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function newDoc(partial: Partial<DrawingDoc> = {}): DrawingDoc {
  const now = new Date().toISOString();
  return {
    id: uuid(), title: "Unbenannte Zeichnung", projectId: null, projectName: null, favorite: false, tags: [],
    createdAt: now, updatedAt: now, rev: 0, dirty: true, deletedAt: null, thumb: null, elementCount: 0,
    role: "owner", ownerId: null, localOnly: false, shareToken: null, content: emptyContent(), ...partial,
  };
}

/** Datei im nativen, bearbeitbaren Format (.nexusdraw). */
export interface NativeFile {
  type: typeof NATIVE_TYPE;
  version: typeof NATIVE_VERSION;
  source: string;
  document: { id: string; title: string; project: string | null; createdAt: string; updatedAt: string; tags: string[] };
  content: DrawingContent;
}

export function toNativeFile(doc: DrawingDoc): NativeFile {
  return {
    type: NATIVE_TYPE, version: NATIVE_VERSION, source: "https://jrn1401.github.io/jopml-nexus/draw/",
    document: { id: doc.id, title: doc.title, project: doc.projectName, createdAt: doc.createdAt, updatedAt: doc.updatedAt, tags: doc.tags },
    content: doc.content,
  };
}

export function contentBytes(c: DrawingContent): number {
  return new TextEncoder().encode(JSON.stringify(c)).length;
}

/** Liest .nexusdraw, .excalidraw (JSON) oder den Inhalt allein und liefert Inhalt + Titel. */
export function parseNativeOrExcalidraw(json: unknown): { title?: string; content: DrawingContent } {
  if (!json || typeof json !== "object") throw new Error("Keine gültige Zeichnungsdatei.");
  const j = json as Record<string, unknown>;
  if (j.type === NATIVE_TYPE && j.content) {
    const c = sanitizeContent(j.content);
    return { title: (j.document as { title?: string } | undefined)?.title, content: c };
  }
  if (j.type === NATIVE_TYPE && Array.isArray(j.elements)) return { content: sanitizeContent(j) };
  if (j.type === "excalidraw" && Array.isArray(j.elements)) {
    const c = emptyContent();
    c.elements = j.elements as RawElement[];
    const as = (j.appState ?? {}) as Record<string, unknown>;
    if (typeof as.viewBackgroundColor === "string") c.appState.viewBackgroundColor = as.viewBackgroundColor;
    if (typeof as.gridModeEnabled === "boolean") c.appState.gridModeEnabled = as.gridModeEnabled;
    const files = (j.files ?? {}) as Record<string, StoredFile>;
    c.files = Object.fromEntries(Object.entries(files).filter(([, f]) => f && typeof f.dataURL === "string" && /^data:image\//.test(f.dataURL)));
    return { content: c };
  }
  throw new Error("Unbekanntes Format. Erwartet .nexusdraw, .excalidraw oder nexus-diagram-JSON.");
}

export function sanitizeContent(raw: unknown): DrawingContent {
  const base = emptyContent();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Partial<DrawingContent>;
  const elements = Array.isArray(r.elements) ? r.elements.filter((e) => e && typeof e === "object" && typeof (e as RawElement).id === "string" && typeof (e as RawElement).type === "string") : [];
  const files: Record<string, StoredFile> = {};
  for (const [k, f] of Object.entries(r.files ?? {})) if (f && typeof f.dataURL === "string" && /^data:image\/(png|jpeg|webp|gif|svg\+xml|avif);/.test(f.dataURL)) files[k] = f;
  const layers = Array.isArray(r.meta?.layers) && r.meta!.layers.length ? r.meta!.layers.filter((l) => l && typeof l.id === "string") : base.meta.layers;
  return {
    ...base,
    elements: elements as RawElement[],
    appState: { ...base.appState, ...(r.appState && typeof r.appState === "object" ? r.appState : {}) },
    files,
    meta: { layers, activeLayer: typeof r.meta?.activeLayer === "string" ? r.meta.activeLayer : layers[0].id },
    ...(Array.isArray(r.skeleton) ? { skeleton: r.skeleton } : {}),
  };
}
