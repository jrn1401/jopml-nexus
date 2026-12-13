// Abgleich zwischen Gerät (IndexedDB) und Nexus (Supabase).
// Ablauf: lokale Änderungen werden mit der Revision hochgeladen, auf der sie beruhen.
// Hat inzwischen ein anderes Gerät gespeichert, lehnt der Server ab (Konflikt) und liefert seinen Stand;
// beide Stände werden Element für Element zusammengeführt (merge.ts) und erneut gespeichert.
// So überschreibt nie ein alter Stand einen neueren, und Offline-Arbeit geht nicht verloren.
import { mergeElements, sceneFingerprint } from "../core/merge.ts";
import type { DrawingContent, DrawingDoc } from "../core/doc.ts";
import { sanitizeContent } from "../core/doc.ts";
import type { RawElement } from "../core/structured.ts";
import { localStore } from "./localStore.ts";
import { CloudError, type Backend, type RemoteMeta, SessionBackend } from "./cloud.ts";

export type SyncStatus = "local" | "offline" | "syncing" | "synced" | "error" | "notInstalled" | "auth";
export interface SyncState { status: SyncStatus; message?: string; lastSync?: string; pending: number; }

type Listener = (s: SyncState) => void;
type DocListener = (doc: DrawingDoc, reason: "merged" | "remote") => void;

export function mergeContent(local: DrawingContent, remote: DrawingContent, base?: RawElement[]): { content: DrawingContent; conflicts: string[]; changedLocal: boolean } {
  const m = mergeElements(local.elements as never[], remote.elements as never[], base as never[] | undefined);
  const files = { ...remote.files, ...local.files };
  // Ebenen: Vereinigung (lokale Einstellungen gewinnen)
  const layers = [...local.meta.layers];
  for (const l of remote.meta.layers) if (!layers.some((x) => x.id === l.id)) layers.push(l);
  return {
    content: { ...local, elements: m.elements as unknown as RawElement[], files, meta: { ...local.meta, layers } },
    conflicts: m.conflicts,
    changedLocal: m.changedLocal || Object.keys(files).length !== Object.keys(local.files).length || layers.length !== local.meta.layers.length,
  };
}

export class SyncEngine {
  backend: Backend | null = null;
  state: SyncState = { status: "local", pending: 0 };
  private listeners = new Set<Listener>();
  private docListeners = new Set<DocListener>();
  private running: Promise<void> | null = null;
  private again = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private soon: ReturnType<typeof setTimeout> | null = null;
  /** Dokument, das gerade im Editor offen ist – wird bei Fernänderungen bevorzugt abgeglichen */
  activeId: string | null = null;

  onState(l: Listener) { this.listeners.add(l); l(this.state); return () => { this.listeners.delete(l); }; }
  onDoc(l: DocListener) { this.docListeners.add(l); return () => { this.docListeners.delete(l); }; }
  private set(s: Partial<SyncState>) { this.state = { ...this.state, ...s }; this.listeners.forEach((l) => l(this.state)); }

  setBackend(b: Backend | null) {
    this.backend = b;
    if (!b) { this.set({ status: "local", message: undefined }); return; }
    this.schedule(0);
    if (!this.timer && typeof window !== "undefined") {
      this.timer = setInterval(() => this.schedule(0), 45_000);
      window.addEventListener("online", () => this.schedule(0));
      window.addEventListener("offline", () => this.set({ status: "offline", message: "Offline – Änderungen werden lokal gespeichert" }));
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") this.schedule(0); });
    }
  }

  /** Nach lokaler Änderung: kurz warten (Tippen/Zeichnen sammeln), dann abgleichen */
  schedule(ms = 2500) {
    if (!this.backend) return;
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => { this.soon = null; void this.run(); }, ms);
  }

  async run(): Promise<void> {
    if (!this.backend) return;
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      do {
        this.again = false;
        try { await this.cycle(); }
        catch (e) { this.fail(e); }
      } while (this.again);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  private fail(e: unknown) {
    const err = e instanceof CloudError ? e : new CloudError(e instanceof Error ? e.message : String(e), "server");
    const status: SyncStatus = err.code === "offline" ? "offline" : err.code === "notInstalled" ? "notInstalled" : err.code === "auth" ? "auth" : "error";
    this.set({ status, message: err.code === "offline" ? "Offline – Änderungen werden lokal gespeichert" : err.message });
  }

  private async cycle() {
    const b = this.backend!;
    if (typeof navigator !== "undefined" && navigator.onLine === false) { this.set({ status: "offline", message: "Offline – Änderungen werden lokal gespeichert" }); return; }
    this.set({ status: "syncing", message: undefined });
    let remote = await b.list();
    let remoteMap = new Map(remote.map((r) => [r.id, r]));
    const locals = await localStore.allDocs();
    // 1) Hochladen (aktives Dokument zuerst)
    const dirty = locals.filter((d) => (d.dirty || d.metaDirty) && !d.localOnly && d.role !== "view").sort((a) => (a.id === this.activeId ? -1 : 1));
    this.set({ pending: dirty.length });
    for (const d of dirty) {
      if (d.dirty && b.canWrite()) await this.push(d.id);
      if (d.metaDirty && b instanceof SessionBackend && remoteMap.has(d.id)) {
        const cur = await localStore.getDoc(d.id);
        if (cur) {
          await b.updateMeta(d.id, { favorite: cur.favorite, deleted_at: cur.deletedAt, tags: cur.tags });
          await localStore.putDoc({ ...cur, metaDirty: false });
        }
      }
      this.set({ pending: Math.max(0, this.state.pending - 1) });
    }
    // Nach dem Hochladen die Serverliste neu holen: sonst gälten gerade erst hochgeladene
    // Zeichnungen als „auf dem Server gelöscht“ (Schritt 3) und würden lokal entfernt.
    if (dirty.length) { remote = await b.list(); remoteMap = new Map(remote.map((r) => [r.id, r])); }
    // 2) Herunterladen: neue oder auf anderen Geräten geänderte Zeichnungen
    const fresh = await localStore.allDocs();
    const freshMap = new Map(fresh.map((d) => [d.id, d]));
    for (const r of remote) {
      const l = freshMap.get(r.id);
      if (!l) { await this.pullNew(r); continue; }
      if (r.rev > l.rev && !l.dirty) await this.pullInto(l, r);
      else if (!l.dirty && !l.metaDirty && (l.favorite !== r.favorite || l.deletedAt !== r.deleted_at || l.role !== r.role || l.shareToken !== r.share_token)) {
        await localStore.putDoc({ ...l, favorite: r.favorite, deletedAt: r.deleted_at, role: r.role, shareToken: r.share_token, thumb: r.thumb ?? l.thumb });
      }
    }
    // 3) Auf anderen Geräten endgültig gelöschte (oder nicht mehr geteilte) Zeichnungen entfernen,
    //    aber nur, wenn hier nichts Ungespeichertes daran hängt
    if (remote.length < 1000 && b.kind === "session") {
      for (const l of fresh) if (l.rev > 0 && !l.dirty && !l.localOnly && !remoteMap.has(l.id)) await localStore.deleteDoc(l.id);
    }
    this.set({ status: "synced", lastSync: new Date().toISOString(), pending: 0 });
  }

  private async pullNew(r: RemoteMeta) {
    const full = await this.backend!.get(r.id);
    const content = sanitizeContent(full.content);
    await localStore.putDoc({
      id: r.id, title: r.title, projectId: r.project_id, projectName: r.project_name, favorite: r.favorite, tags: r.tags ?? [],
      createdAt: r.created_at, updatedAt: r.updated_at, rev: full.rev, dirty: false, deletedAt: r.deleted_at, thumb: r.thumb,
      elementCount: r.element_count, role: full.role, ownerId: r.owner_id, localOnly: false, shareToken: r.share_token,
      content, baseElements: content.elements,
    });
  }

  private async pullInto(l: DrawingDoc, r: RemoteMeta) {
    const full = await this.backend!.get(r.id);
    const cur = await localStore.getDoc(l.id);
    if (!cur) return;
    if (cur.dirty) return; // inzwischen lokal geändert → beim nächsten Hochladen zusammenführen
    const content = sanitizeContent(full.content);
    const next: DrawingDoc = { ...cur, title: full.title, rev: full.rev, content: { ...content, appState: { ...content.appState, ...pickView(cur.content) } },
      updatedAt: full.updated_at, favorite: r.favorite, deletedAt: r.deleted_at, thumb: r.thumb ?? cur.thumb, elementCount: r.element_count, role: full.role,
      projectId: full.project_id, projectName: full.project_name, baseElements: content.elements, shareToken: r.share_token };
    await localStore.putDoc(next);
    this.docListeners.forEach((fn) => fn(next, "remote"));
  }

  /** Lädt ein Dokument hoch; bei Konflikt zusammenführen und erneut versuchen. */
  async push(id: string, snapshot?: "manual"): Promise<"ok" | "merged" | "skipped"> {
    const b = this.backend;
    if (!b) return "skipped";
    let merged = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const d = await localStore.getDoc(id);
      if (!d || d.localOnly || d.role === "view") return "skipped";
      if (!d.dirty && !snapshot) return merged ? "merged" : "ok";
      const res = await b.save({ id: d.id, baseRev: d.rev, title: d.title, content: d.content, thumb: d.thumb, projectId: d.projectId, projectName: d.projectName,
        elementCount: d.elementCount, snapshot: snapshot ?? (merged ? "conflict" : undefined) });
      const now = await localStore.getDoc(id);
      if (!now) return "skipped";
      if ("ok" in res && res.ok) {
        // Während des Hochladens weitergezeichnet? Dann bleibt das Dokument „dirty“
        const changedMeanwhile = sceneFingerprint(now.content.elements as never[]) !== sceneFingerprint(d.content.elements as never[]) || Object.keys(now.content.files).length !== Object.keys(d.content.files).length;
        await localStore.putDoc({ ...now, rev: res.rev, dirty: changedMeanwhile || now.title !== d.title, updatedAt: res.updated_at, baseElements: d.content.elements });
        return merged ? "merged" : "ok";
      }
      const conflict = res as Extract<typeof res, { conflict: true }>;
      const remoteContent = sanitizeContent(conflict.content);
      const m = mergeContent(now.content, remoteContent, now.baseElements);
      const next: DrawingDoc = { ...now, rev: conflict.rev, content: m.content, dirty: true };
      await localStore.putDoc(next);
      merged = true;
      if (m.changedLocal) this.docListeners.forEach((fn) => fn(next, "merged"));
      snapshot = undefined;
    }
    throw new CloudError("Speichern nicht möglich: die Zeichnung wird gerade auf einem anderen Gerät stark verändert. Bitte gleich erneut versuchen.", "server");
  }
}

function pickView(c: DrawingContent) {
  const { scrollX, scrollY, zoom, theme } = c.appState;
  return { scrollX, scrollY, zoom, theme };
}

export const sync = new SyncEngine();
