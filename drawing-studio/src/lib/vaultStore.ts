// Ideen-Vault: Speichern als Zeichnung (Gerät + Nexus-Abgleich), Eingang von KIs übernehmen,
// Obsidian-Ordner auf dem PC synchron halten (File System Access API) und ZIP-Export.
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { emptyContent, type DrawingDoc } from "../core/doc.ts";
import { MINDMAP_META, mindMapToDiagram, rootOf, type MindMap } from "../core/mindmap.ts";
import { toSkeleton, type RawElement } from "../core/structured.ts";
import { addIdeas, applyNotes, ideasFromInbox, importSources, mindmapsIn, INBOX_PREFIX, type SourceHandoff, newVault, vaultFiles, vaultFromElements, VAULT_MAP_ID, VAULT_TITLE } from "../core/vault.ts";
import { createDoc, trashDoc } from "./docs.ts";
import { localStore } from "./localStore.ts";
import { sync } from "./sync.ts";
import { account } from "./account.ts";
import { SessionBackend, supabase } from "./cloud.ts";

type El = RawElement & { customData?: Record<string, unknown>; containerId?: string | null; boundElements?: { id: string; type: string }[] | null; text?: string };

export const VAULT_TAG = "ideen-vault";
const live = (d: DrawingDoc) => !d.deletedAt;

/** Vorhandener Vault (zuletzt geändert zuerst) oder null. */
export async function findVault(): Promise<{ doc: DrawingDoc; map: MindMap } | null> {
  const docs = (await localStore.allDocs()).filter((d) => live(d) && d.role !== "view" && (d.title === VAULT_TITLE || d.tags.includes(VAULT_TAG)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const doc of docs) {
    const map = vaultFromElements(doc.content.elements);
    if (map) return { doc, map };
  }
  return null;
}

export async function createVault(title: string): Promise<{ doc: DrawingDoc; map: MindMap }> {
  const map = newVault(title.trim() || "Meine Ideen");
  const content = emptyContent();
  content.elements = buildElements(map, []);
  const doc = await createDoc({ title: VAULT_TITLE, tags: [VAULT_TAG], content, elementCount: content.elements.filter((e) => !e.isDeleted).length });
  return { doc, map };
}

/**
 * Elemente des Vaults neu erzeugen. IDs bleiben stabil (Knoten mm-v-<id>, Text <id>-t, Linie <id>-c),
 * Versionen steigen gegenüber dem alten Stand. So führt der Abgleich Änderungen von zwei Geräten
 * Element für Element zusammen, und gelöschte Ideen werden als gelöscht markiert (nicht entfernt).
 */
export function buildElements(map: MindMap, old: readonly RawElement[]): RawElement[] {
  const olds = old as El[];
  const oldRoot = olds.find((e) => !e.isDeleted && e.customData?.[MINDMAP_META] === map.id && e.customData?.mindParent === null);
  const idFor = (nodeId: string) => `mm-v-${nodeId}`;
  const diagram = mindMapToDiagram(map, oldRoot ? { x: Math.round(oldRoot.x as number), y: Math.round(oldRoot.y as number) } : { x: 0, y: 0 }, idFor);
  const created = convertToExcalidrawElements(toSkeleton(diagram) as never, { regenerateIds: false }) as unknown as El[];
  // Textelemente stabil benennen
  const rename = new Map<string, string>();
  for (const e of created) if (e.type === "text" && e.containerId) rename.set(e.id, `${e.containerId}-t`);
  for (const e of created) {
    if (rename.has(e.id)) e.id = rename.get(e.id)!;
    if (e.boundElements) e.boundElements = e.boundElements.map((b) => ({ ...b, id: rename.get(b.id) ?? b.id }));
  }
  const oldById = new Map(olds.map((e) => [e.id, e]));
  const nonce = () => Math.floor(Math.random() * 2 ** 31);
  for (const e of created) {
    const o = oldById.get(e.id);
    if (o) { e.version = (o.version ?? 1) + 1; e.versionNonce = nonce(); }
  }
  const newIds = new Set(created.map((e) => e.id));
  const isVaultEl = (e: El) => e.customData?.[MINDMAP_META] === map.id || (typeof e.containerId === "string" && e.containerId.startsWith("mm-v-")) || e.id.startsWith("mm-v-");
  const kept = olds.filter((e) => !newIds.has(e.id)).map((e) => (!e.isDeleted && isVaultEl(e) ? { ...e, isDeleted: true, version: (e.version ?? 1) + 1, versionNonce: nonce() } : e));
  return [...kept, ...(created as RawElement[])];
}

export async function saveVault(docId: string, map: MindMap): Promise<DrawingDoc> {
  const d = await localStore.getDoc(docId);
  if (!d) throw new Error("Der Vault wurde auf diesem Gerät nicht gefunden.");
  const elements = buildElements(map, d.content.elements);
  const next: DrawingDoc = {
    ...d, title: d.title || VAULT_TITLE, tags: d.tags.includes(VAULT_TAG) ? d.tags : [...d.tags, VAULT_TAG],
    content: { ...d.content, elements, skeleton: undefined }, dirty: true, updatedAt: new Date().toISOString(),
    elementCount: elements.filter((e) => !e.isDeleted).length, thumb: null,
  };
  await localStore.putDoc(next);
  sync.schedule(1200);
  return next;
}

/** Zeichnungen „Ideen-Eingang …“ (von Claude, ChatGPT, Gemini) übernehmen und in den Papierkorb legen. */
export async function importInbox(docId: string, map: MindMap): Promise<{ map: MindMap; count: number; from: string[] }> {
  const inbox = (await localStore.allDocs()).filter((d) => live(d) && d.id !== docId && d.title.startsWith(INBOX_PREFIX) && d.role === "owner")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  let m = map, count = 0;
  const from: string[] = [];
  for (const d of inbox) {
    const ideas = ideasFromInbox(d.content);
    const r = addIdeas(m, ideas);
    m = r.map;
    count += r.placements.filter((p) => !p.skipped).length;
    from.push(d.title);
    await trashDoc(d.id, true);
  }
  return { map: m, count, from };
}

/**
 * Automatisch eintragen: Mindmaps aus anderen Zeichnungen (dieses Gerät/Nexus), und wenn angemeldet
 * Nexus-Projekte und Übergaben zwischen KIs. Fehler einzelner Quellen werden übergangen.
 */
export async function importAutoSources(docId: string, map: MindMap): Promise<{ map: MindMap; added: number; updated: number }> {
  const docs = (await localStore.allDocs()).filter((d) => live(d) && d.id !== docId && !d.title.startsWith(INBOX_PREFIX));
  const mindmaps = docs.flatMap((d) => mindmapsIn(d.content.elements).map((m) => ({ docId: d.id, title: d.title, map: m })));
  let projects: { id: string; name: string }[] = [];
  let handoffs: SourceHandoff[] = [];
  const b = account().backend;
  if (b instanceof SessionBackend && typeof navigator !== "undefined" && navigator.onLine !== false) {
    projects = await b.projects().catch(() => []);
    const r = await supabase().from("nx_ai_handoffs").select("id,project,task,done,next,status,from_agent,created_at").order("created_at", { ascending: false }).limit(200);
    if (!r.error) handoffs = (r.data ?? []) as SourceHandoff[];
  }
  return importSources(map, { projects, handoffs, mindmaps });
}

// ---------------------------------------------------------------- Obsidian-Ordner auf dem PC (optional)

type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: "readwrite" }) => Promise<PermissionState>;
  entries?: () => AsyncIterable<[string, FileSystemHandle]>;
};
const DIR_KEY = "vault-dir";
const MANIFEST = ".nexus-vault.json";

export const folderSupported = () => typeof window !== "undefined" && "showDirectoryPicker" in window;

export async function connectedFolder(): Promise<DirHandle | null> {
  try { return (await localStore.get<DirHandle | null>(DIR_KEY, null)) ?? null; } catch { return null; }
}

export async function chooseFolder(): Promise<DirHandle> {
  const pick = (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker;
  const h = await pick({ id: "nexus-ideen-vault", mode: "readwrite", startIn: "documents" });
  await localStore.set(DIR_KEY, h);
  return h;
}

export async function disconnectFolder() { await localStore.set(DIR_KEY, null); }

/** Darf ohne Nachfrage geschrieben werden? `ask` fragt (nur nach Klick erlaubt). */
export async function folderReady(h: DirHandle, ask = false): Promise<boolean> {
  const q = (await h.queryPermission?.({ mode: "readwrite" })) ?? "granted";
  if (q === "granted") return true;
  if (!ask) return false;
  return ((await h.requestPermission?.({ mode: "readwrite" })) ?? "denied") === "granted";
}

async function dirFor(root: DirHandle, path: string[], create: boolean): Promise<FileSystemDirectoryHandle | null> {
  let d: FileSystemDirectoryHandle = root;
  for (const p of path) {
    try { d = await d.getDirectoryHandle(p, { create }); } catch { return null; }
  }
  return d;
}

async function readText(root: DirHandle, path: string): Promise<string | null> {
  const parts = path.split("/");
  const d = await dirFor(root, parts.slice(0, -1), false);
  if (!d) return null;
  try { return await (await (await d.getFileHandle(parts[parts.length - 1])).getFile()).text(); } catch { return null; }
}

async function writeText(root: DirHandle, path: string, text: string) {
  const parts = path.split("/");
  const d = (await dirFor(root, parts.slice(0, -1), true))!;
  const f = await d.getFileHandle(parts[parts.length - 1], { create: true });
  const w = await f.createWritable();
  await w.write(text);
  await w.close();
}

async function removeFile(root: DirHandle, path: string) {
  const parts = path.split("/");
  const d = await dirFor(root, parts.slice(0, -1), false);
  try { await d?.removeEntry(parts[parts.length - 1]); } catch { /* schon weg */ }
}

/** Alle .md-Dateien (bis 3 Ordner tief, ohne .obsidian & Co.). */
async function listNotes(root: DirHandle, prefix = "", depth = 0, out: { path: string; text: string }[] = []) {
  if (!root.entries) return out;
  for await (const [name, h] of root.entries()) {
    if (name.startsWith(".")) continue;
    if (h.kind === "directory" && depth < 3) await listNotes(h as DirHandle, `${prefix}${name}/`, depth + 1, out);
    else if (h.kind === "file" && /\.md$/i.test(name) && out.length < 3000) {
      const f = await (h as FileSystemFileHandle).getFile();
      if (f.size < 512 * 1024) out.push({ path: `${prefix}${name}`, text: await f.text() });
    }
  }
  return out;
}

/**
 * Ordner und Vault abgleichen: erst Änderungen aus Obsidian übernehmen, dann den Vault hineinschreiben.
 * Gelöscht werden nur Dateien, die Drawing Studio selbst geschrieben hat und die umbenannt wurden.
 */
export async function syncFolder(h: DirHandle, map: MindMap): Promise<{ map: MindMap; changed: number; added: number; written: number }> {
  const manifest = JSON.parse((await readText(h, MANIFEST)) ?? "{}") as { files?: Record<string, string> };
  const owned = manifest.files ?? {};
  // Dateien, die wir für eine Idee geschrieben hatten, die inzwischen anders heißt, nicht als „neu“ lesen
  const notes = (await listNotes(h)).filter((n) => !Object.values(owned).includes(n.path) || Object.entries(owned).some(([id, p]) => p === n.path && map.nodes.some((x) => x.id === id)));
  const r = applyNotes(map, notes);
  const files = vaultFiles(r.map);
  const byPath = new Map(notes.map((n) => [n.path, n.text]));
  let written = 0;
  const nextOwned: Record<string, string> = {};
  for (const f of files) {
    const id = f.content.match(/^---\nid: (\S+)/)?.[1];
    if (id) nextOwned[id] = f.path;
    if (byPath.get(f.path) === f.content) continue;
    await writeText(h, f.path, f.content);
    written++;
  }
  for (const [id, p] of Object.entries(owned)) if (nextOwned[id] !== p) await removeFile(h, p);
  await writeText(h, MANIFEST, JSON.stringify({ app: "nexus-drawing-studio", vault: rootOf(r.map).label, updated: new Date().toISOString(), files: nextOwned }, null, 1));
  return { map: r.map, changed: r.changed, added: r.added, written };
}

/** Markdown-Dateien (z. B. aus Obsidian) einmalig einlesen. */
export async function importNoteFiles(map: MindMap, files: File[]): Promise<{ map: MindMap; changed: number; added: number }> {
  const notes: { path: string; text: string }[] = [];
  for (const f of files) {
    if (!/\.md$/i.test(f.name) || f.size > 512 * 1024) continue;
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    notes.push({ path: rel.split("/").slice(rel.includes("/") ? 1 : 0).join("/"), text: await f.text() });
  }
  return applyNotes(map, notes);
}

// ---------------------------------------------------------------- ZIP (ohne Bibliothek, unkomprimiert)

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files: { path: string; content: string }[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.path), data = enc.encode(f.content), crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); // UTF-8-Namen
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const size = central.reduce((s, x) => s + x.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)] as BlobPart[], { type: "application/zip" });
}

export { VAULT_MAP_ID };
