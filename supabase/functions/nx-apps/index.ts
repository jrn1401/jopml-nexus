// JOPML Nexus – nx-apps: Schnittstelle für eigene Apps (Creator Suite, Makro-Launcher, …).
//
// Ablauf:
//   1. POST /connect   Bearer nxk_… (Verbindungsschlüssel)  → App kalibriert sich (Manifest) und bekommt
//                      ein Sitzungs-Token nxa_… (24 h). Kann die App Schlüssel speichern (can_store_key),
//                      rotiert der Verbindungsschlüssel alle 30 Tage selbst (next_key in der Antwort).
//   2. POST /heartbeat Bearer nxa_… {status, status_text, metrics, processes} → offene Befehle + ggf. neues Token
//   3. POST /logs      {logs:[{level, message, source, data, at}]}
//   4. POST /data      {data:{schlüssel: wert | null}}
//   5. GET  /commands  → offene Befehle;  POST /commands/<id>/result {status, message, result}
//   6. POST /disconnect → App meldet sich ab
//   7. GET  /status    Bearer nxk_… mit NUR dem Recht „display“ (Display-Schlüssel) → Status, Kennzahlen,
//                      Prozesse und die letzten Hinweise der App, nur lesen (z. B. Claude-Status-Display)
//                      ?homelab=1 → zusätzlich „homelab“: alle Homelab-Knoten desselben Besitzers (Plattform endet
//                      auf -server/-ai-node/-pc/-pi) mit Rolle, Status, RAM/Platte, Containern – ohne Hostnamen
//
// Sicherheit: Schlüssel nur als SHA-256-Hash in der Datenbank, Rechte (Scopes) pro Schlüssel, Größenlimits,
// einfache Ratenbegrenzung, keine Schlüssel in Antworten oder Protokollen (außer dem neu ausgestellten).
import { createClient } from "npm:@supabase/supabase-js@2";
import { HOMELAB_PLATFORM_FILTER, homelabList } from "./homelab.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-client-info, apikey",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const out = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (code: string, error: string, s: number) => out({ error, code }, s);

const SESSION_H = 24;              // Gültigkeit eines Sitzungs-Tokens
const RENEW_BEFORE_H = 6;          // so lange vor Ablauf gibt der Heartbeat ein neues Token aus
const ROTATE_CONNECT_DAYS = 30;    // Verbindungsschlüssel rotiert selbst (nur wenn die App ihn speichern kann)
const OLD_CONNECT_GRACE_D = 7;     // alter Verbindungsschlüssel gilt danach noch so lange
const MAX_BODY = 256_000;
const MAX_LOGS_PER_MIN = 600;
const LEVELS = new Set(["debug", "info", "warn", "error"]);
const STATUSES = new Set(["online", "warnung", "fehler"]);
const RESULT_STATUSES = new Set(["ok", "fehler", "abgelehnt"]);

const enc = new TextEncoder();
async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomKey(prefix: string) {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return prefix + [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const str = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : null);
const hoursFromNow = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();

type Key = { id: string; app_id: string; owner_id: string; kind: string; scopes: string[]; auto_rotate: boolean; created_at: string; expires_at: string | null; parent_id: string | null; last_used_at: string | null };

async function authKey(req: Request, kind: "connect" | "session"): Promise<Key | Response> {
  const m = /^Bearer\s+(nx[ka]_[0-9a-f]{48})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) return fail("no_key", kind === "connect" ? "Verbindungsschlüssel (nxk_…) fehlt" : "Sitzungs-Token (nxa_…) fehlt", 401);
  const want = kind === "connect" ? "nxk_" : "nxa_";
  if (!m[1].startsWith(want)) return fail("wrong_key", kind === "connect" ? "Hier wird der Verbindungsschlüssel nxk_… erwartet" : "Hier wird das Sitzungs-Token nxa_… erwartet – zuerst /connect aufrufen", 401);
  const { data } = await db.from("nx_app_keys")
    .select("id,app_id,owner_id,kind,scopes,auto_rotate,created_at,expires_at,revoked_at,parent_id,last_used_at")
    .eq("key_hash", await sha256(m[1])).eq("kind", kind).maybeSingle();
  if (!data || data.revoked_at) return fail(kind === "session" ? "token_invalid" : "key_invalid", "Schlüssel ungültig oder widerrufen", 401);
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return fail(kind === "session" ? "token_expired" : "key_expired", "Schlüssel abgelaufen", 401);
  if (!data.last_used_at || Date.now() - new Date(data.last_used_at).getTime() > 60_000) {
    await db.from("nx_app_keys").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  }
  return data as Key;
}
const need = (k: Key, scope: string) => (k.scopes.includes(scope) ? null : fail("scope", `Dem Schlüssel fehlt das Recht „${scope}“`, 403));

async function readJson(req: Request): Promise<Record<string, unknown> | Response> {
  const raw = await req.text();
  if (raw.length > MAX_BODY) return fail("too_large", "Anfrage zu groß", 413);
  if (!raw.trim()) return {};
  try {
    const j = JSON.parse(raw);
    if (typeof j !== "object" || j === null || Array.isArray(j)) return fail("bad_json", "JSON-Objekt erwartet", 400);
    return j;
  } catch { return fail("bad_json", "Kein gültiges JSON", 400); }
}

async function issueSession(k: Key) {
  const token = randomKey("nxa_");
  const expires_at = hoursFromNow(SESSION_H);
  await db.from("nx_app_keys").insert({ app_id: k.app_id, owner_id: k.owner_id, kind: "session", prefix: token.slice(0, 12), key_hash: await sha256(token), scopes: k.scopes, parent_id: k.kind === "connect" ? k.id : k.parent_id, expires_at });
  return { token, expires_at };
}

// Manifest prüfen und auf das Nötige kürzen
function cleanManifest(m: any) {
  const cmds = Array.isArray(m?.commands) ? m.commands : [];
  const commands = cmds.slice(0, 50).map((c: any) => {
    const name = str(typeof c === "string" ? c : c?.name, 80);
    if (!name || !/^[\w.:-]+$/.test(name)) return null;
    const params: Record<string, unknown> = {};
    if (c && typeof c.params === "object" && !Array.isArray(c.params)) {
      for (const [pk, pv] of Object.entries(c.params).slice(0, 20)) {
        const p = pv as any;
        params[pk.slice(0, 40)] = { type: ["string", "number", "boolean", "json"].includes(p?.type) ? p.type : "string", description: str(p?.description, 200), required: !!p?.required, default: p?.default ?? null, options: Array.isArray(p?.options) ? p.options.slice(0, 30) : null };
      }
    }
    return { name, description: str(c?.description, 300), params, danger: !!c?.danger };
  }).filter(Boolean);
  const list = (v: unknown, n = 50) => (Array.isArray(v) ? v.slice(0, n).map((x: any) => (typeof x === "string" ? { name: x.slice(0, 80) } : { name: str(x?.name, 80), label: str(x?.label, 80), unit: str(x?.unit, 20), description: str(x?.description, 200) })).filter((x: any) => x.name) : []);
  return { commands, metrics: list(m?.metrics), data: list(m?.data), links: Array.isArray(m?.links) ? m.links.slice(0, 10).map((l: any) => ({ label: str(l?.label, 60), url: /^https:\/\//.test(l?.url ?? "") ? String(l.url).slice(0, 300) : null })).filter((l: any) => l.url) : [] };
}

async function handleConnect(req: Request) {
  const k = await authKey(req, "connect");
  if (k instanceof Response) return k;
  if (k.scopes.includes("display")) return fail("display_key", "Ein Display-Schlüssel kann nur lesen (GET /status)", 403);
  const b = await readJson(req);
  if (b instanceof Response) return b;
  const man = (b.manifest ?? b) as any;
  const caps = cleanManifest(man);
  const now = new Date().toISOString();
  const poll = Math.max(5, Math.min(3600, Number(man?.poll_seconds) || 30));
  const { data: app } = await db.from("nx_apps").update({
    capabilities: caps, version: str(man?.version, 40), platform: str(man?.platform, 80), host: str(man?.host, 120),
    poll_seconds: poll, calibrated_at: now, last_seen: now, status: "online", status_text: null, updated_at: now,
  }).eq("id", k.app_id).select("id,name").single();
  // abgelaufene Sitzungen dieser App aufräumen
  await db.from("nx_app_keys").delete().eq("app_id", k.app_id).eq("kind", "session").lt("expires_at", now);
  const s = await issueSession(k);
  const res: Record<string, unknown> = { ok: true, app_id: k.app_id, name: app?.name, token: s.token, expires_at: s.expires_at, poll_seconds: poll, scopes: k.scopes, capabilities: caps };
  // Selbst-Rotation des Verbindungsschlüssels
  const ageDays = (Date.now() - new Date(k.created_at).getTime()) / 86400_000;
  if (b.can_store_key === true && k.auto_rotate && ageDays >= ROTATE_CONNECT_DAYS) {
    const { data: newer } = await db.from("nx_app_keys").select("id").eq("app_id", k.app_id).eq("kind", "connect").is("revoked_at", null).gt("created_at", k.created_at).limit(1);
    if (!newer?.length) {
      const nk = randomKey("nxk_");
      await db.from("nx_app_keys").insert({ app_id: k.app_id, owner_id: k.owner_id, kind: "connect", prefix: nk.slice(0, 12), key_hash: await sha256(nk), scopes: k.scopes, auto_rotate: true });
      const graceEnd = new Date(Date.now() + OLD_CONNECT_GRACE_D * 86400_000);
      if (!k.expires_at || new Date(k.expires_at) > graceEnd) await db.from("nx_app_keys").update({ expires_at: graceEnd.toISOString() }).eq("id", k.id);
      res.next_key = nk;
      res.next_key_note = `Neuen Verbindungsschlüssel speichern – der alte gilt noch ${OLD_CONNECT_GRACE_D} Tage.`;
    }
  }
  await log(k, "info", "nexus", `Verbunden und kalibriert (${caps.commands.length} Befehle, ${caps.metrics.length} Kennzahlen)`);
  return out(res);
}

async function log(k: Key, level: string, source: string, message: string) {
  await db.from("nx_app_logs").insert({ app_id: k.app_id, owner_id: k.owner_id, level, source, message });
}

async function pendingCommands(k: Key) {
  const now = new Date().toISOString();
  const { data } = await db.from("nx_app_commands").select("id,action,params,created_at,expires_at")
    .eq("app_id", k.app_id).eq("status", "offen").gt("expires_at", now).order("created_at").limit(20);
  const rows = data ?? [];
  if (rows.length) await db.from("nx_app_commands").update({ status: "abgeholt", picked_at: now }).in("id", rows.map((r) => r.id)).eq("status", "offen");
  return rows;
}

async function handleHeartbeat(req: Request) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const denied = need(k, "heartbeat");
  if (denied) return denied;
  const b = await readJson(req);
  if (b instanceof Response) return b;
  const now = new Date().toISOString();
  const upd: Record<string, unknown> = { last_seen: now, updated_at: now, status: STATUSES.has(b.status as string) ? b.status : "online", status_text: str(b.status_text, 300) };
  if (b.metrics && typeof b.metrics === "object" && !Array.isArray(b.metrics)) upd.metrics = b.metrics;
  if (Array.isArray(b.processes)) upd.processes = (b.processes as unknown[]).slice(0, 100);
  if (str(b.version, 40)) upd.version = str(b.version, 40);
  const { data: app } = await db.from("nx_apps").update(upd).eq("id", k.app_id).select("poll_seconds").single();
  // Verlauf: höchstens ein Messpunkt pro Minute
  if (upd.metrics && Object.keys(upd.metrics as object).length) {
    const { data: last } = await db.from("nx_app_metrics").select("at").eq("app_id", k.app_id).order("at", { ascending: false }).limit(1).maybeSingle();
    if (!last || Date.now() - new Date(last.at).getTime() > 55_000) await db.from("nx_app_metrics").insert({ app_id: k.app_id, owner_id: k.owner_id, data: upd.metrics });
  }
  const res: Record<string, unknown> = { ok: true, poll_seconds: app?.poll_seconds ?? 30 };
  if (k.scopes.includes("commands")) res.commands = await pendingCommands(k);
  // Token läuft bald ab → neues ausgeben, altes gilt noch 10 Minuten
  if (k.expires_at && new Date(k.expires_at).getTime() - Date.now() < RENEW_BEFORE_H * 3600_000) {
    const s = await issueSession(k);
    await db.from("nx_app_keys").update({ expires_at: new Date(Date.now() + 10 * 60_000).toISOString() }).eq("id", k.id);
    res.token = s.token; res.expires_at = s.expires_at;
  }
  return out(res);
}

async function handleLogs(req: Request) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const denied = need(k, "logs");
  if (denied) return denied;
  const b = await readJson(req);
  if (b instanceof Response) return b;
  const list = Array.isArray(b.logs) ? b.logs : [b];
  const since = new Date(Date.now() - 60_000).toISOString();
  const { count } = await db.from("nx_app_logs").select("id", { count: "exact", head: true }).eq("app_id", k.app_id).gt("at", since);
  if ((count ?? 0) + list.length > MAX_LOGS_PER_MIN) return fail("rate", `Zu viele Logs (höchstens ${MAX_LOGS_PER_MIN} pro Minute)`, 429);
  const rows = list.slice(0, 100).map((l: any) => {
    const at = l?.at && !isNaN(Date.parse(l.at)) && Math.abs(Date.parse(l.at) - Date.now()) < 7 * 86400_000 ? new Date(l.at).toISOString() : new Date().toISOString();
    const msg = str(l?.message, 2000);
    if (!msg) return null;
    const data = l?.data && typeof l.data === "object" && JSON.stringify(l.data).length <= 8000 ? l.data : null;
    return { app_id: k.app_id, owner_id: k.owner_id, at, level: LEVELS.has(l?.level) ? l.level : "info", source: str(l?.source, 80), message: msg, data };
  }).filter(Boolean);
  if (rows.length) {
    const { error } = await db.from("nx_app_logs").insert(rows);
    if (error) return fail("db", "Speichern fehlgeschlagen", 500);
  }
  return out({ ok: true, saved: rows.length });
}

async function handleData(req: Request) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const denied = need(k, "data");
  if (denied) return denied;
  const b = await readJson(req);
  if (b instanceof Response) return b;
  const d = b.data;
  if (!d || typeof d !== "object" || Array.isArray(d)) return fail("bad_data", "Erwartet: {\"data\": {\"schlüssel\": wert}}", 400);
  const entries = Object.entries(d as Record<string, unknown>).slice(0, 50);
  const now = new Date().toISOString();
  const up: unknown[] = [], del: string[] = [];
  for (const [key, value] of entries) {
    const kk = key.slice(0, 80);
    if (!kk) continue;
    if (value === null) { del.push(kk); continue; }
    if (JSON.stringify(value).length > 50_000) return fail("too_large", `Wert für „${kk}“ ist größer als 50 KB`, 413);
    up.push({ app_id: k.app_id, owner_id: k.owner_id, key: kk, value, updated_at: now });
  }
  const { count } = await db.from("nx_app_data").select("key", { count: "exact", head: true }).eq("app_id", k.app_id);
  if ((count ?? 0) + up.length > 500) return fail("limit", "Höchstens 500 Daten-Schlüssel pro App", 422);
  if (up.length) { const { error } = await db.from("nx_app_data").upsert(up, { onConflict: "app_id,key" }); if (error) return fail("db", "Speichern fehlgeschlagen", 500); }
  if (del.length) await db.from("nx_app_data").delete().eq("app_id", k.app_id).in("key", del);
  return out({ ok: true, saved: up.length, deleted: del.length });
}

async function handleCommands(req: Request) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const denied = need(k, "commands");
  if (denied) return denied;
  return out({ commands: await pendingCommands(k) });
}

async function handleResult(req: Request, id: string) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const denied = need(k, "commands");
  if (denied) return denied;
  const b = await readJson(req);
  if (b instanceof Response) return b;
  if (!RESULT_STATUSES.has(b.status as string)) return fail("bad_status", "status muss ok, fehler oder abgelehnt sein", 422);
  const result = b.result !== undefined && JSON.stringify(b.result).length <= 50_000 ? b.result : null;
  const { data } = await db.from("nx_app_commands").update({ status: b.status, message: str(b.message, 500), result, done_at: new Date().toISOString() })
    .eq("id", id).eq("app_id", k.app_id).in("status", ["offen", "abgeholt"]).select("id,action");
  if (!data?.length) return fail("not_open", "Befehl unbekannt oder schon abgeschlossen", 409);
  if (b.status !== "ok") await log(k, "warn", "nexus", `Befehl „${data[0].action}“: ${b.status}${str(b.message, 200) ? " – " + str(b.message, 200) : ""}`);
  return out({ ok: true });
}

// Nur lesen, für Displays. Kein Sitzungs-Token nötig, damit kleine Geräte (ESP32) mit einem Aufruf auskommen.
async function handleStatus(req: Request) {
  const k = await authKey(req, "connect");
  if (k instanceof Response) return k;
  if (!k.scopes.includes("display")) return fail("scope", "Hier wird ein Display-Schlüssel erwartet (App › Schlüssel › Display-Schlüssel)", 403);
  const u = new URL(req.url);
  const nLogs = Math.max(0, Math.min(20, Number(u.searchParams.get("logs") ?? 8) || 0));
  const { data: app } = await db.from("nx_apps").select("name,status,status_text,metrics,processes,poll_seconds,last_seen,version").eq("id", k.app_id).single();
  if (!app) return fail("not_found", "App nicht gefunden", 404);
  const stale = !app.last_seen || Date.now() - new Date(app.last_seen).getTime() > Math.max((app.poll_seconds || 30) * 3, 90) * 1000;
  const logs = nLogs ? (await db.from("nx_app_logs").select("at,level,source,message").eq("app_id", k.app_id).neq("source", "nexus")
    .order("at", { ascending: false }).limit(nLogs)).data ?? [] : [];
  let homelab: ReturnType<typeof homelabList> | undefined;
  if (u.searchParams.get("homelab") === "1") {
    // Nur Apps desselben Besitzers; Hostnamen und sonstige Kennzahlen verlassen die Funktion nicht.
    const { data: rows } = await db.from("nx_apps").select("name,platform,status,metrics,poll_seconds,last_seen")
      .eq("owner_id", k.owner_id).or(HOMELAB_PLATFORM_FILTER).limit(50);
    homelab = homelabList(rows ?? [], Date.now());
  }
  return out({
    name: app.name, status: stale ? "offline" : app.status, status_text: app.status_text, last_seen: app.last_seen,
    metrics: app.metrics ?? {}, processes: app.processes ?? [], logs: logs.map((l) => ({ ...l, message: String(l.message).slice(0, 300) })),
    ...(homelab ? { homelab } : {}),
    server_time: new Date().toISOString(),
  });
}

async function handleDisconnect(req: Request) {
  const k = await authKey(req, "session");
  if (k instanceof Response) return k;
  const now = new Date().toISOString();
  await db.from("nx_apps").update({ status: "offline", status_text: "Abgemeldet", last_seen: now, updated_at: now }).eq("id", k.app_id);
  await db.from("nx_app_keys").update({ revoked_at: now }).eq("id", k.id);
  return out({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  try {
    if (req.method === "GET" && /\/nx-apps$/.test(path)) return out({ ok: true, api: "JOPML Nexus Apps", version: 1, docs: "https://jrn1401.github.io/jopml-nexus/sdk/README.md" });
    if (req.method === "POST" && path.endsWith("/connect")) return await handleConnect(req);
    if (req.method === "POST" && path.endsWith("/heartbeat")) return await handleHeartbeat(req);
    if (req.method === "POST" && path.endsWith("/logs")) return await handleLogs(req);
    if (req.method === "POST" && path.endsWith("/data")) return await handleData(req);
    if (req.method === "POST" && path.endsWith("/disconnect")) return await handleDisconnect(req);
    if (req.method === "GET" && path.endsWith("/commands")) return await handleCommands(req);
    if (req.method === "GET" && path.endsWith("/status")) return await handleStatus(req);
    const r = /\/commands\/([0-9a-f-]{36})\/result$/.exec(path);
    if (r && req.method === "POST") return await handleResult(req, r[1]);
    return fail("not_found", "Unbekannter Pfad", 404);
  } catch (e) {
    console.error("nx-apps", e instanceof Error ? e.message : "Fehler");
    return fail("server", "Interner Fehler", 500);
  }
});
