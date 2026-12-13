// Verbindung zu Nexus (Supabase). Zwei Wege:
//  - Sitzung: dieselbe Google-Anmeldung wie in Nexus (Web/iPad, gleiche Herkunft → geteilte Sitzung)
//  - Zugangsschlüssel (nxd_…): für die Desktop-App und Claude/MCP, ohne Browser-Anmeldung
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { CONFIG } from "../config.ts";
import type { DrawingContent, Role } from "../core/doc.ts";

export interface RemoteMeta {
  id: string; title: string; project_id: string | null; project_name: string | null; favorite: boolean; tags: string[];
  rev: number; updated_at: string; created_at: string; element_count: number; thumb: string | null; deleted_at: string | null;
  owner_id: string | null; role: Role; share_token: string | null;
}
export interface RemoteDoc extends RemoteMeta { content: DrawingContent; }
export type SaveResult = { ok: true; rev: number; updated_at: string } | { conflict: true; rev: number; title: string; content: DrawingContent; updated_at: string };
export interface SaveArgs {
  id: string; baseRev: number; title: string; content: DrawingContent; thumb: string | null;
  projectId: string | null; projectName: string | null; elementCount: number; snapshot?: "auto" | "manual" | "conflict" | "restore"; force?: boolean;
}
export interface VersionInfo { id: number; rev: number; title: string; reason: string; element_count: number; created_at: string; }
export interface TokenInfo { id: string; name: string; prefix: string; scopes: string[]; expires_at: string; last_used_at: string | null; revoked_at: string | null; created_at: string; }
export interface ProjectRef { id: string; name: string; }

export class CloudError extends Error {
  constructor(message: string, public code: "offline" | "auth" | "missing" | "forbidden" | "server" | "notInstalled") { super(message); }
}

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  client ??= createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: "pkce", storageKey: CONFIG.authStorageKey },
  });
  return client;
}

function wrap(err: { message?: string; code?: string; status?: number } | null | undefined): CloudError {
  const m = err?.message ?? "Unbekannter Fehler";
  if (typeof navigator !== "undefined" && navigator.onLine === false) return new CloudError("Keine Internetverbindung", "offline");
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return new CloudError("Server nicht erreichbar", "offline");
  if (err?.code === "PGRST202" || err?.code === "42P01" || /Could not find the function|does not exist/i.test(m)) return new CloudError("Drawing Studio ist in der Datenbank noch nicht eingerichtet (Migration nx_drawing_studio.sql fehlt).", "notInstalled");
  if (err?.code === "28000" || /JWT|Ungültiger Schlüssel|Nicht angemeldet/i.test(m)) return new CloudError(m, "auth");
  if (err?.code === "42501") return new CloudError(m, "forbidden");
  if (err?.code === "P0002") return new CloudError(m, "missing");
  return new CloudError(m, "server");
}

export interface Backend {
  readonly kind: "session" | "token";
  /** Anzeigename des Kontos/Schlüssels */
  who(): Promise<{ label: string; userId: string | null; scopes: string[] } | null>;
  list(): Promise<RemoteMeta[]>;
  get(id: string): Promise<RemoteDoc>;
  save(a: SaveArgs): Promise<SaveResult>;
  versions(id: string): Promise<VersionInfo[]>;
  canWrite(): boolean;
}

const META = "id,title,project_id,project_name,favorite,tags,rev,updated_at,created_at,element_count,thumb,deleted_at,owner_id,share_token";

export class SessionBackend implements Backend {
  readonly kind = "session" as const;
  private uid: string | null = null;
  constructor(private sb = supabase()) {}
  async who() {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    if (!u) return null;
    this.uid = u.id;
    return { label: u.email ?? (u.is_anonymous ? "Gast" : "Angemeldet"), userId: u.id, scopes: ["read", "write"] };
  }
  canWrite() { return true; }
  private role(owner: string | null): Role { return owner && owner === this.uid ? "owner" : "edit"; }
  async list(): Promise<RemoteMeta[]> {
    if (!this.uid) await this.who();
    const { data, error } = await this.sb.from("nx_drawings").select(META).order("updated_at", { ascending: false }).limit(1000);
    if (error) throw wrap(error);
    const shared = new Map<string, string>();
    if (data?.some((d) => d.owner_id !== this.uid)) {
      const { data: s } = await this.sb.from("nx_drawing_shares").select("drawing_id,role").eq("user_id", this.uid!);
      for (const x of s ?? []) shared.set(x.drawing_id, x.role);
    }
    return (data ?? []).map((d) => ({ ...d, role: d.owner_id === this.uid ? "owner" : ((shared.get(d.id) as Role) ?? "view") })) as RemoteMeta[];
  }
  async get(id: string): Promise<RemoteDoc> {
    if (!this.uid) await this.who();
    const { data, error } = await this.sb.from("nx_drawings").select(`${META},content`).eq("id", id).maybeSingle();
    if (error) throw wrap(error);
    if (!data) throw new CloudError("Zeichnung nicht gefunden", "missing");
    let role: Role = this.role(data.owner_id);
    if (role !== "owner") {
      const { data: s } = await this.sb.from("nx_drawing_shares").select("role").eq("drawing_id", id).eq("user_id", this.uid!).maybeSingle();
      role = (s?.role as Role) ?? "view";
    }
    return { ...(data as unknown as RemoteDoc), role };
  }
  async save(a: SaveArgs): Promise<SaveResult> {
    const { data, error } = await this.sb.rpc("nx_draw_save", {
      p_id: a.id, p_base_rev: a.baseRev, p_title: a.title, p_content: a.content, p_thumb: a.thumb,
      p_project_id: a.projectId, p_project_name: a.projectName, p_element_count: a.elementCount, p_snapshot: a.snapshot ?? null, p_force: a.force ?? false,
    });
    if (error) throw wrap(error);
    return data as SaveResult;
  }
  async versions(id: string): Promise<VersionInfo[]> {
    const { data, error } = await this.sb.from("nx_drawing_versions").select("id,rev,title,reason,element_count,created_at").eq("drawing_id", id).order("created_at", { ascending: false }).limit(60);
    if (error) throw wrap(error);
    return data as VersionInfo[];
  }
  async versionContent(versionId: number): Promise<{ content: DrawingContent; title: string }> {
    const { data, error } = await this.sb.from("nx_drawing_versions").select("content,title").eq("id", versionId).single();
    if (error) throw wrap(error);
    return data as { content: DrawingContent; title: string };
  }
  async restore(versionId: number): Promise<SaveResult> {
    const { data, error } = await this.sb.rpc("nx_draw_restore", { p_version: versionId });
    if (error) throw wrap(error);
    return data as SaveResult;
  }
  async updateMeta(id: string, patch: Partial<Pick<RemoteMeta, "favorite" | "deleted_at" | "tags" | "project_id" | "project_name" | "title">>): Promise<void> {
    const { error } = await this.sb.from("nx_drawings").update(patch).eq("id", id);
    if (error) throw wrap(error);
  }
  async remove(id: string): Promise<void> {
    const { error } = await this.sb.from("nx_drawings").delete().eq("id", id);
    if (error) throw wrap(error);
  }
  async share(id: string, email: string, role: "view" | "edit"): Promise<{ pending: boolean }> {
    const { data, error } = await this.sb.rpc("nx_draw_share", { p_id: id, p_email: email, p_role: role });
    if (error) throw wrap(error);
    return data as { pending: boolean };
  }
  async shares(id: string): Promise<{ user_id: string; email: string; role: string }[]> {
    const { data, error } = await this.sb.rpc("nx_draw_shares", { p_id: id });
    if (error) throw wrap(error);
    return data ?? [];
  }
  async unshare(id: string, userId: string): Promise<void> {
    const { error } = await this.sb.from("nx_drawing_shares").delete().eq("drawing_id", id).eq("user_id", userId);
    if (error) throw wrap(error);
  }
  async setLink(id: string, on: boolean): Promise<string | null> {
    const { data, error } = await this.sb.rpc("nx_draw_set_link", { p_id: id, p_on: on });
    if (error) throw wrap(error);
    return (data as string | null) ?? null;
  }
  async tokens(): Promise<TokenInfo[]> {
    const { data, error } = await this.sb.from("nx_draw_tokens").select("id,name,prefix,scopes,expires_at,last_used_at,revoked_at,created_at").order("created_at", { ascending: false });
    if (error) throw wrap(error);
    return data as TokenInfo[];
  }
  async createToken(name: string, scopes: string[], days: number): Promise<{ token: string; expires_at: string }> {
    const { data, error } = await this.sb.rpc("nx_draw_token_create", { p_name: name, p_scopes: scopes, p_days: days });
    if (error) throw wrap(error);
    return data as { token: string; expires_at: string };
  }
  async revokeToken(id: string): Promise<void> {
    const { error } = await this.sb.rpc("nx_draw_token_revoke", { p_id: id });
    if (error) throw wrap(error);
  }
  async library(): Promise<unknown[] | null> {
    const { data, error } = await this.sb.from("nx_draw_library").select("items").maybeSingle();
    if (error) throw wrap(error);
    return (data?.items as unknown[]) ?? null;
  }
  async saveLibrary(items: unknown[]): Promise<void> {
    const { error } = await this.sb.from("nx_draw_library").upsert({ owner_id: this.uid, items, updated_at: new Date().toISOString() });
    if (error) throw wrap(error);
  }
  async projects(): Promise<ProjectRef[]> {
    const out: ProjectRef[] = [];
    const a = await this.sb.from("nx_projects").select("id,name").order("name").limit(500);
    if (!a.error) out.push(...(a.data ?? []));
    // Admin-Projekte (cc_projects) sind nur für Admins lesbar; für alle anderen liefert RLS einfach nichts
    const b = await this.sb.from("cc_projects").select("id,name").order("name").limit(500);
    if (!b.error) for (const p of b.data ?? []) if (!out.some((x) => x.id === p.id)) out.push(p);
    return out;
  }
}

export class TokenBackend implements Backend {
  readonly kind = "token" as const;
  private scopes: string[] = [];
  constructor(private token: string, private sb = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } })) {}
  private async call<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.sb.rpc("nx_draw_api", { p_token: this.token, p_action: action, p_args: args });
    if (error) throw wrap(error);
    return data as T;
  }
  canWrite() { return this.scopes.includes("write"); }
  async who() {
    const r = await this.call<{ name: string; scopes: string[] }>("whoami");
    this.scopes = r.scopes;
    return { label: `Schlüssel „${r.name}“`, userId: null, scopes: r.scopes };
  }
  async list(): Promise<RemoteMeta[]> {
    const rows = await this.call<(Omit<RemoteMeta, "project_name"> & { project: string | null })[]>("list", { limit: 200 });
    return rows.map((r) => ({ ...r, project_name: r.project, thumb: null, deleted_at: null, owner_id: null, share_token: null }));
  }
  async get(id: string): Promise<RemoteDoc> {
    const r = await this.call<RemoteDoc & { project: string | null }>("get", { id });
    return { ...r, project_name: r.project, thumb: null, owner_id: null, share_token: null };
  }
  async save(a: SaveArgs): Promise<SaveResult> {
    return this.call<SaveResult>("save", { id: a.id, base_rev: a.baseRev, title: a.title, content: a.content, thumb: a.thumb ?? "", project_id: a.projectId, project: a.projectName, element_count: a.elementCount });
  }
  async versions(id: string): Promise<VersionInfo[]> { return this.call<VersionInfo[]>("versions", { id }); }
}

export async function publicDrawing(token: string): Promise<{ id: string; title: string; content: DrawingContent; updated_at: string } | null> {
  if (!/^[0-9a-f]{32}$/.test(token)) return null;
  const { data, error } = await supabase().rpc("nx_draw_public", { p_token: token });
  if (error) throw wrap(error);
  return data;
}
