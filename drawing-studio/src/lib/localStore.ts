// Lokaler Speicher (IndexedDB): alle Zeichnungen liegen immer zuerst auf dem Gerät.
// Dadurch funktioniert Zeichnen ohne Internet, und nach einem Absturz ist der letzte Stand da.
import type { DrawingDoc } from "../core/doc.ts";

const DB_NAME = "nexus-drawing-studio";
const DB_VERSION = 1;
type StoreName = "docs" | "kv";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("kv")) db.createObjectStore("kv");
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbp = null; };
      resolve(db);
    };
    req.onerror = () => { dbp = null; reject(req.error ?? new Error("IndexedDB nicht verfügbar")); };
    req.onblocked = () => reject(new Error("Speicher ist blockiert – bitte andere Tabs von Drawing Studio schließen."));
  });
  return dbp;
}

function tx<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result: T;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error ?? new Error("Speicherfehler"));
    t.onabort = () => reject(t.error ?? new Error((t.error as DOMException | null)?.name === "QuotaExceededError" ? "Gerätespeicher voll" : "Speichern abgebrochen"));
  }));
}

export const localStore = {
  async getDoc(id: string): Promise<DrawingDoc | undefined> { return tx<DrawingDoc | undefined>("docs", "readonly", (s) => s.get(id)); },
  async putDoc(doc: DrawingDoc): Promise<void> { await tx("docs", "readwrite", (s) => { s.put(doc); }); notify(doc.id); },
  async deleteDoc(id: string): Promise<void> { await tx("docs", "readwrite", (s) => { s.delete(id); }); notify(id); },
  async allDocs(): Promise<DrawingDoc[]> { return (await tx<DrawingDoc[]>("docs", "readonly", (s) => s.getAll())) ?? []; },
  async get<T>(key: string, fallback: T): Promise<T> { const v = await tx<T | undefined>("kv", "readonly", (s) => s.get(key)); return v === undefined ? fallback : v; },
  async set(key: string, value: unknown): Promise<void> { await tx("kv", "readwrite", (s) => { s.put(value, key); }); },
  /** Für Tests */
  async reset(): Promise<void> { await tx("docs", "readwrite", (s) => { s.clear(); }); await tx("kv", "readwrite", (s) => { s.clear(); }); },
};

// Änderungen auch an andere offene Tabs melden (z. B. Übersicht in Tab A, Zeichnung in Tab B)
type Listener = (id: string) => void;
const listeners = new Set<Listener>();
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("nexus-draw") : null;
channel?.addEventListener("message", (e) => { if (typeof e.data?.id === "string") listeners.forEach((l) => l(e.data.id)); });
function notify(id: string) { listeners.forEach((l) => l(id)); channel?.postMessage({ id }); }
export function onLocalChange(l: Listener): () => void { listeners.add(l); return () => listeners.delete(l); }

/** Bittet den Browser, den Speicher nicht automatisch zu leeren (wichtig auf iPad/Safari). */
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persisted?.()) || (await navigator.storage?.persist?.()) || false; } catch { return false; }
}
