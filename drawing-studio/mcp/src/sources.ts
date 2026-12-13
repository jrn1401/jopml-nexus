// Woher die Zeichnungen kommen:
//  - Nexus (Zugangsschlüssel nxd_…): über die gesicherte Datenbankfunktion nx_draw_api.
//    Der Schlüssel ist gehasht gespeichert, hat Rechte (lesen/schreiben), Ablaufdatum und ist widerrufbar.
//  - Lokaler Ordner: .nexusdraw-/.excalidraw-Dateien (z. B. die automatische Sicherung der Desktop-App).
import { readdir, readFile, writeFile, stat, mkdir } from "node:fs/promises";
import { join, resolve, relative, sep, basename } from "node:path";
import { randomUUID } from "node:crypto";
import { parseNativeOrExcalidraw, NATIVE_TYPE, NATIVE_VERSION, type DrawingContent } from "../../src/core/doc.ts";
import type { DrawingInfo } from "./drawings.ts";
import { CONFIG } from "../../src/config.ts";

export interface Drawing extends DrawingInfo { content: DrawingContent; }
export interface Source {
  readonly label: string;
  readonly canWrite: boolean;
  list(query?: string, limit?: number): Promise<DrawingInfo[]>;
  get(id: string): Promise<Drawing>;
  create(title: string, content: DrawingContent, elementCount: number, project?: string | null): Promise<DrawingInfo>;
}

// Öffentliche Projektadresse und öffentlicher (anon) Schlüssel von Nexus – dieselben wie in der Web-App.
// Ohne gültigen nxd_-Schlüssel gibt nx_draw_api nichts heraus.
export const SUPABASE_URL = CONFIG.supabaseUrl;
export const SUPABASE_ANON = CONFIG.supabaseKey;

export class TokenSource implements Source {
  readonly label = "Nexus";
  canWrite = false;
  private token: string;
  private url: string;
  private key: string;
  private fetchFn: typeof fetch;
  constructor(token: string, url = SUPABASE_URL, key = SUPABASE_ANON, fetchFn: typeof fetch = fetch) {
    this.token = token; this.url = url; this.key = key; this.fetchFn = fetchFn;
    if (!/^nxd_[0-9a-f]{48}$/.test(token)) throw new Error("NEXUS_DRAW_TOKEN hat nicht das Format nxd_ + 48 Hex-Zeichen.");
  }
  private async call<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
    const r = await this.fetchFn(`${this.url}/rest/v1/rpc/nx_draw_api`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: this.key, authorization: `Bearer ${this.key}` },
      body: JSON.stringify({ p_token: this.token, p_action: action, p_args: args }),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await r.text();
    if (!r.ok) {
      let msg = text;
      try { msg = (JSON.parse(text) as { message?: string }).message ?? text; } catch { /* Text bleibt */ }
      throw new Error(`Nexus: ${msg.slice(0, 300)}`);
    }
    return JSON.parse(text) as T;
  }
  async init() {
    const w = await this.call<{ name: string; scopes: string[]; expires_at: string }>("whoami");
    this.canWrite = w.scopes.includes("write");
    return w;
  }
  async list(query?: string, limit = 50) {
    return this.call<DrawingInfo[]>("list", { query: query ?? null, limit });
  }
  async get(id: string): Promise<Drawing> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Ungültige Zeichnungs-ID.");
    return this.call<Drawing>("get", { id });
  }
  async create(title: string, content: DrawingContent, elementCount: number, project?: string | null) {
    if (!this.canWrite) throw new Error("Der Schlüssel darf nur lesen. In Drawing Studio › Einstellungen einen Schlüssel mit Schreibrecht anlegen.");
    const r = await this.call<{ ok?: boolean; id: string; rev: number; updated_at: string }>("create", { title, content, project: project ?? null, element_count: elementCount });
    return { id: r.id, title, rev: r.rev, updated_at: r.updated_at };
  }
}

const EXT = /\.(nexusdraw|excalidraw)$/i;

export class FolderSource implements Source {
  readonly label: string;
  readonly canWrite: boolean;
  private dir: string;
  constructor(dir: string, canWrite: boolean) { this.dir = resolve(dir); this.canWrite = canWrite; this.label = `Ordner ${this.dir}`; }
  /** IDs sind relative Pfade; nie außerhalb des Ordners lesen/schreiben */
  private path(id: string) {
    const p = resolve(this.dir, id);
    const rel = relative(this.dir, p);
    if (rel.startsWith("..") || rel.includes(`..${sep}`) || resolve(p) === this.dir || !EXT.test(p)) throw new Error("Ungültige Datei.");
    return p;
  }
  private async walk(d: string, depth = 0): Promise<string[]> {
    const out: string[] = [];
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.name.startsWith(".")) continue;
      const p = join(d, e.name);
      if (e.isDirectory() && depth < 3) out.push(...(await this.walk(p, depth + 1)));
      else if (e.isFile() && EXT.test(e.name)) out.push(p);
    }
    return out;
  }
  async list(query?: string, limit = 50) {
    const files = await this.walk(this.dir);
    const rows: DrawingInfo[] = [];
    for (const f of files) {
      const s = await stat(f);
      if (s.size > 25 * 1024 * 1024) continue;
      rows.push({ id: relative(this.dir, f).split(sep).join("/"), title: basename(f).replace(EXT, ""), updated_at: s.mtime.toISOString() });
    }
    const q = query?.toLowerCase();
    return rows.filter((r) => !q || r.title.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
      .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? "")).slice(0, Math.min(Math.max(limit, 1), 500));
  }
  async get(id: string): Promise<Drawing> {
    const p = this.path(id);
    const s = await stat(p);
    if (s.size > 25 * 1024 * 1024) throw new Error("Datei ist zu groß.");
    const r = parseNativeOrExcalidraw(JSON.parse(await readFile(p, "utf8")));
    return { id, title: r.title ?? basename(p).replace(EXT, ""), content: r.content, updated_at: s.mtime.toISOString() };
  }
  async create(title: string, content: DrawingContent, elementCount: number, project?: string | null) {
    if (!this.canWrite) throw new Error("Schreiben ist ausgeschaltet (NEXUS_DRAW_ALLOW_WRITE=1 setzen).");
    const safe = title.replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-").trim().slice(0, 80) || "Zeichnung";
    const id = `${safe} (${randomUUID().slice(0, 8)}).nexusdraw`;
    const p = this.path(id);
    await mkdir(this.dir, { recursive: true });
    const now = new Date().toISOString();
    const file = { type: NATIVE_TYPE, version: NATIVE_VERSION, source: "nexus-drawing-mcp", document: { id: randomUUID(), title, project: project ?? null, createdAt: now, updatedAt: now, tags: [] }, content };
    await writeFile(p, JSON.stringify(file, null, 1), { flag: "wx" }); // nie eine vorhandene Datei überschreiben
    return { id, title, updated_at: now, element_count: elementCount };
  }
}
