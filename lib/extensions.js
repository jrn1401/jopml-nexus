// Aktivierte Erweiterungen (Apps, Skills, Plugins) pro Konto: Tabelle nx_my_extensions, solange sie noch nicht
// live ist ersatzweise nur in diesem Browser (localStorage). live() sagt, welcher Weg gerade gilt.
import { sb, local } from "./api.js";

let mode = null; // "db" | "local"
const KEY = "ext:mine";
const missing = (e) => /nx_my_extensions|does not exist|schema cache|PGRST205|42P01/i.test(e?.message || e?.code || "");

export async function list() {
  if (mode !== "local") {
    const { data, error } = await sb.from("nx_my_extensions").select("kind,item_id,enabled,permissions,settings");
    if (!error) { mode = "db"; return data || []; }
    if (!missing(error)) throw error;
    mode = "local";
  }
  return local.get(KEY, []);
}
export const live = () => mode === "db";

export async function save(row) {
  const r = { kind: row.kind, item_id: row.item_id, enabled: row.enabled !== false, permissions: row.permissions || [], settings: row.settings || {} };
  if (mode === null) await list();
  if (mode === "db") {
    const { error } = await sb.from("nx_my_extensions").upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: "owner_id,kind,item_id" });
    if (error) throw error;
    return;
  }
  const all = local.get(KEY, []).filter((x) => !(x.kind === r.kind && x.item_id === r.item_id));
  local.set(KEY, [...all, r]);
}

export async function remove(kind, item_id) {
  if (mode === null) await list();
  if (mode === "db") { const { error } = await sb.from("nx_my_extensions").delete().match({ kind, item_id }); if (error) throw error; return; }
  local.set(KEY, local.get(KEY, []).filter((x) => !(x.kind === kind && x.item_id === item_id)));
}

export async function get(kind, item_id) { return (await list()).find((x) => x.kind === kind && x.item_id === item_id) || null; }

/** Katalog-Dateien laden (catalog/*.json, liegen neben index.html). */
const cache = {};
export async function catalog(name) {
  cache[name] ||= fetch(`catalog/${name}.json`, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`Katalog ${name} nicht gefunden`); return r.json(); });
  return cache[name];
}
