// App-Zentrale: alle eigenen Apps (Creator Suite, Makro-Launcher, …) an einem Ort.
// Übersicht mit Status/Heartbeat, Detailseite mit Kennzahlen, Prozessen, Befehlen, Logs, Daten, Schlüsseln und Einbau.
// Lesen per RLS (nur eigene Zeilen), Schreiben nur über die RPCs nx_app_* (prüfen den Besitzer).
import { sb, q, rpc } from "../lib/api.js";
import { CONFIG } from "../config.js";
import { h, icon, clear, fmtAgo, fmtDateTime, fmtNum, empty, stat, toast, toastErr, modal, confirmDialog, formModal, copyText } from "../lib/ui.js";
import { sparkline } from "../lib/charts.js";

const API = `${CONFIG.supabaseUrl}/functions/v1/nx-apps`;
const SDK_JS = "https://jrn1401.github.io/jopml-nexus/sdk/nexus-app.js";
const SDK_PY = "https://jrn1401.github.io/jopml-nexus/sdk/nexus_app.py";
const SCOPES = [["heartbeat", "Heartbeat, Kennzahlen, Prozesse"], ["logs", "Logs senden"], ["data", "Daten speichern"], ["commands", "Befehle empfangen"]];
const LEVEL = { debug: ["Debug", "idle"], info: ["Info", "ok"], warn: ["Warnung", "warn"], error: ["Fehler", "bad"] };
const CMD_STATUS = { offen: ["Wartet", "b-idle"], abgeholt: ["Läuft", "b-pri"], ok: ["Erledigt", "b-ok"], fehler: ["Fehler", "b-bad"], abgelehnt: ["Abgelehnt", "b-warn"], abgelaufen: ["Abgelaufen", "b-idle"], abgebrochen: ["Abgebrochen", "b-idle"] };
let lastTab = "overview";

export function liveStatus(a) {
  if (!a.last_seen) return { key: "neu", label: "Noch nicht verbunden", cls: "b-idle", dot: "idle" };
  const stale = Date.now() - new Date(a.last_seen).getTime() > Math.max((a.poll_seconds || 30) * 3, 90) * 1000;
  if (stale || a.status === "offline") return { key: "offline", label: "Offline", cls: "b-bad", dot: "bad" };
  if (a.status === "fehler") return { key: "fehler", label: "Fehler", cls: "b-bad", dot: "bad" };
  if (a.status === "warnung") return { key: "warnung", label: "Warnung", cls: "b-warn", dot: "warn" };
  return { key: "online", label: "Online", cls: "b-ok", dot: "ok" };
}
const badgeFor = (a) => { const s = liveStatus(a); return h("span.badge", { class: s.cls }, s.label); };

export default async function appsView({ args }) {
  return args?.[0] ? detail(args[0]) : list();
}

// ---------------- Übersicht ----------------
async function list() {
  const since = new Date(Date.now() - 86400_000).toISOString();
  const [apps, errs, open] = await Promise.all([
    q(sb.from("nx_apps").select("id,name,description,status,status_text,version,platform,host,capabilities,metrics,processes,poll_seconds,last_seen,calibrated_at,created_at").order("name")),
    q(sb.from("nx_app_logs").select("app_id").eq("level", "error").gt("at", since).limit(1000)),
    q(sb.from("nx_app_commands").select("app_id").in("status", ["offen", "abgeholt"]).limit(1000)),
  ]);
  const errBy = count(errs), openBy = count(open);
  const online = apps.filter((a) => ["online", "warnung"].includes(liveStatus(a).key)).length;
  const head = h("div.page-head", h("div", h("h1", "Apps"), h("p", "Alle verbundenen Apps an einem Ort: Status, Prozesse, Logs, Daten und Befehle.")),
    h("div.row", h("button.btn.primary", { onclick: () => createApp() }, icon("plus"), "App verbinden")));
  if (!apps.length) {
    return h("div", head, h("div.card", empty("box", "Noch keine App verbunden",
      "Lege eine App an. Du bekommst einen Verbindungsschlüssel und einen fertigen Einbau-Prompt für Claude Code. Sobald die App läuft, meldet sie sich hier und zeigt, was sie kann.",
      h("button.btn.primary", { onclick: () => createApp() }, icon("plus"), "Erste App verbinden"))), howItWorks());
  }
  return h("div.stack", { style: { gap: "16px" } }, head,
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 190px), 1fr))" } },
      stat("Apps", fmtNum(apps.length), { ic: "box" }),
      stat("Online", `${online} / ${apps.length}`, { ic: "activity", sub: apps.length - online ? `${apps.length - online} offline oder neu` : "alle erreichbar" }),
      stat("Fehler (24 h)", fmtNum(errs.length), { ic: "alert", sub: errs.length ? "in den Logs" : "keine" }),
      stat("Offene Befehle", fmtNum(open.length), { ic: "terminal" })),
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 320px), 1fr))" } }, apps.map((a) => appCard(a, errBy[a.id] || 0, openBy[a.id] || 0))),
    howItWorks(true));
}
const count = (rows) => rows.reduce((m, r) => ((m[r.app_id] = (m[r.app_id] || 0) + 1), m), {});

function appCard(a, errs, open) {
  const caps = a.capabilities || {};
  const m = Object.entries(a.metrics || {}).filter(([, v]) => typeof v === "number" || typeof v === "string").slice(0, 3);
  return h("a.card", { href: `#/apps/${a.id}`, style: { display: "block", padding: "16px", textDecoration: "none", color: "inherit" } },
    h("div.row.between", h("div.row", { style: { gap: "10px", minWidth: 0 } }, h("span.dot", { class: liveStatus(a).dot }), h("strong.ellipsis", a.name)), badgeFor(a)),
    h("div.faint", { style: { fontSize: "12.5px", marginTop: "6px" } },
      [a.last_seen ? `Heartbeat ${fmtAgo(a.last_seen)}` : "Wartet auf die erste Anmeldung", a.version ? `v${a.version}` : null, a.platform].filter(Boolean).join(" · ")),
    a.status_text ? h("div.muted", { style: { fontSize: "12.5px", marginTop: "6px" } }, a.status_text) : null,
    m.length ? h("div.row", { style: { gap: "14px", marginTop: "10px", flexWrap: "wrap" } }, m.map(([k, v]) => h("div", h("div.faint", { style: { fontSize: "11px" } }, k), h("strong", typeof v === "number" ? fmtNum(v) : String(v).slice(0, 24))))) : null,
    h("div.row", { style: { gap: "12px", marginTop: "10px", fontSize: "12px", flexWrap: "wrap" } },
      h("span.muted", icon("terminal"), ` ${(caps.commands || []).length} Befehle`),
      h("span.muted", icon("cpu"), ` ${(a.processes || []).length} Prozesse`),
      errs ? h("span", { style: { color: "var(--bad)" } }, icon("alert"), ` ${errs} Fehler/24 h`) : null,
      open ? h("span.muted", icon("clock"), ` ${open} offen`) : null));
}

function howItWorks(collapsed = false) {
  const body = h("ol", { style: { margin: "0", paddingLeft: "20px", lineHeight: 1.7, fontSize: "13.5px" } },
    h("li", h("b", "App anlegen"), " – du bekommst einen Verbindungsschlüssel (", h("code", "nxk_…"), "). Er wird nur einmal angezeigt und nur als Hash gespeichert."),
    h("li", h("b", "Einbauen"), " – den Einbau-Prompt in Claude Code einfügen oder das SDK (JavaScript/Python) selbst einbinden."),
    h("li", h("b", "Kalibrieren"), " – beim Start meldet die App, was sie kann: Befehle, Kennzahlen, Daten. Nexus passt die Ansicht daran an."),
    h("li", h("b", "Steuern"), " – hier siehst du Heartbeat, Prozesse, Logs und Daten und schickst Befehle. Die App holt sie beim nächsten Heartbeat ab."),
    h("li", h("b", "Sicher"), " – Sitzungs-Tokens gelten 24 h und erneuern sich selbst; der Verbindungsschlüssel rotiert alle 30 Tage, wenn die App ihn speichern darf. Widerrufen geht jederzeit."));
  return collapsed ? h("details.card", { style: { padding: "14px 16px" } }, h("summary", { style: { cursor: "pointer", fontWeight: 600 } }, "So funktioniert die App-Zentrale"), h("div", { style: { marginTop: "10px" } }, body))
    : h("section.card", h("div.card-head", h("h3", "So funktioniert es")), h("div.card-body", body));
}

// ---------------- Neue App ----------------
function createApp() {
  formModal("App verbinden", [
    { name: "name", label: "Name", required: true, placeholder: "z. B. Creator Suite", max: 80 },
    { name: "description", label: "Beschreibung", type: "textarea", rows: 2, max: 500, ai: false },
    ...SCOPES.map(([k, t]) => ({ name: "s_" + k, label: `Recht: ${t}`, type: "checkbox", value: true })),
    { name: "auto", label: "Verbindungsschlüssel automatisch rotieren (alle 30 Tage, wenn die App ihn speichern darf)", type: "checkbox", value: true },
  ], async (v) => {
    const scopes = SCOPES.map(([k]) => k).filter((k) => v["s_" + k]);
    if (!scopes.length) throw new Error("Mindestens ein Recht auswählen");
    const r = await rpc("nx_app_create", { p_name: v.name, p_description: v.description || null, p_scopes: scopes, p_auto_rotate: !!v.auto });
    showKey({ id: r.app_id, name: v.name }, r.key, () => { location.hash = `#/apps/${r.app_id}`; });
  }, { submit: "Schlüssel erzeugen" });
}

// Zeigt einen frisch erzeugten Schlüssel genau einmal – mit Einbau-Prompt und Code
function showKey(app, key, after) {
  const m = modal(`Verbindungsschlüssel für ${app.name}`, h("div.stack", { style: { gap: "12px" } },
    h("div.banner.warn", icon("lock"), h("div", h("b", "Nur jetzt sichtbar. "), "Nexus speichert nur einen Hash. Kopiere den Schlüssel oder den Einbau-Prompt jetzt. Verloren? Einfach einen neuen erzeugen.")),
    codeBlock("Schlüssel", key),
    embedTabs(app, key)), {
    wide: true, onClose: after,
    foot: [h("button.btn.primary", { onclick: () => m.close() }, "Fertig")],
  });
}

function codeBlock(title, text) {
  return h("div", h("div.row.between", { style: { marginBottom: "6px" } }, h("strong", { style: { fontSize: "13px" } }, title),
    h("button.btn.sm", { onclick: () => copyText(text) }, icon("copy"), "Kopieren")), h("pre.code", { style: { maxHeight: "320px", overflow: "auto" } }, text));
}

function embedTabs(app, key) {
  const k = key || "nxk_…  (unter „Schlüssel“ einen neuen erzeugen – er wird nur einmal angezeigt)";
  const tabs = [["prompt", "Prompt für Claude Code", () => claudePrompt(app, k)], ["js", "JavaScript", () => jsSnippet()], ["py", "Python", () => pySnippet()], ["env", ".env", () => `NEXUS_APP_KEY=${k}\n`], ["curl", "Test mit curl", () => curlSnippet(k)]];
  const box = h("div");
  const bar = h("div.tabs");
  const show = (id) => {
    bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
    const t = tabs.find((x) => x[0] === id);
    clear(box, codeBlock(t[1], t[2]()));
  };
  tabs.forEach(([id, label]) => bar.append(h("button", { type: "button", dataset: { id }, onclick: () => show(id) }, label)));
  show("prompt");
  return h("div", bar, box);
}

function claudePrompt(app, key) {
  return `Verbinde diese App mit meiner App-Zentrale in JOPML Nexus, damit ich sie von dort überwachen und steuern kann.

App in Nexus: ${app.name}${app.id ? ` (ID ${app.id})` : ""}
API: ${API}
Verbindungsschlüssel: ${key}

1. Schlüssel sicher ablegen: als Umgebungsvariable NEXUS_APP_KEY (z. B. in .env, die in .gitignore steht, oder im Secret-Speicher der Plattform). Nie in Code, Repo, Logs oder Fehlermeldungen schreiben.
2. SDK einbinden (keine Abhängigkeiten):
   - JavaScript/TypeScript: ${SDK_JS} ins Projekt kopieren (z. B. src/lib/nexus-app.js)
   - Python: ${SDK_PY} ins Projekt kopieren
   - andere Sprachen: die HTTP-API unten direkt nutzen.
3. Kalibrieren: Untersuche den Code und melde beim Start (connect) alles, was ich in Nexus sehen und steuern soll:
   - commands: die wichtigsten sicheren Aktionen der App (z. B. Dienst neu starten, Cache leeren, Job starten/stoppen, Wartungsmodus) mit Beschreibung und Parametern ({name: {type: string|number|boolean|json, required, description, options}}). Riskante Aktionen mit danger: true. Keine Befehle, die beliebigen Code, Shell-Befehle oder Dateipfade von außen ausführen.
   - metrics: aussagekräftige Kennzahlen (z. B. Warteschlange, aktive Nutzer, Fehler pro Stunde, RAM/CPU, Kosten) – bei jedem Heartbeat senden.
   - processes: laufende Teilprozesse/Worker/Jobs mit name, status und wenn möglich pid, cpu, memoryMb.
   - data: wichtige Zustände (Konfiguration ohne Geheimnisse, letzter Lauf, Version der Daten …) per set(key, value).
4. Logs: Warnungen, Fehler und wichtige Ereignisse mit log(level, message, data) senden (level: debug|info|warn|error). Keine Geheimnisse, Tokens oder personenbezogenen Daten.
5. Status: setStatus("warnung" | "fehler", "kurzer Grund") bei Problemen, sonst "online". Beim Beenden stop() aufrufen.
6. Rotation: Wenn die App eine Datei schreiben darf, saveKey (JS) bzw. key_file (Python) auf z. B. .nexus-key setzen (in .gitignore). Dann erneuert Nexus den Verbindungsschlüssel alle 30 Tage automatisch.
7. Robustheit: Ist Nexus nicht erreichbar, läuft die App normal weiter (das SDK wiederholt mit Backoff). Die Nexus-Anbindung darf den Start nie blockieren oder abbrechen.
8. Test: App starten. In Nexus unter Apps → ${app.name} muss sie „Online“ sein, Kennzahlen und Prozesse zeigen, und der Befehl „ping“ muss mit „Erledigt“ beantwortet werden.

HTTP-API (alle Antworten JSON, Fehler als {error, code}):
- POST /connect        Authorization: Bearer <nxk_…>  Body {"manifest": {version, platform, host, poll_seconds, commands, metrics, data}, "can_store_key": bool}
                       → {token: "nxa_…", expires_at, poll_seconds, next_key?}  (next_key sofort speichern, falls vorhanden)
- POST /heartbeat      Authorization: Bearer <nxa_…>  Body {status: online|warnung|fehler, status_text, metrics:{}, processes:[], version}
                       → {commands: [{id, action, params}], token?}  (neues token übernehmen, falls vorhanden)
- POST /logs           {logs: [{level, message, source, data, at}]}   (max. 100 pro Aufruf, 600 pro Minute)
- POST /data           {data: {key: value | null}}                    (null löscht)
- GET  /commands       → {commands: [...]}
- POST /commands/<id>/result  {status: ok|fehler|abgelehnt, message, result}
- POST /disconnect
Bei HTTP 401 mit code token_expired/token_invalid erneut /connect aufrufen. Der Befehl „ping“ ist immer erlaubt und soll {pong: true} liefern.`;
}

function jsSnippet() {
  return `// npm: nichts nötig – Datei kopieren: ${SDK_JS}
import { NexusApp } from "./nexus-app.js";
import fs from "node:fs";

const nexus = new NexusApp({
  key: fs.existsSync(".nexus-key") ? fs.readFileSync(".nexus-key", "utf8").trim() : process.env.NEXUS_APP_KEY,
  version: "1.0.0",
  platform: process.platform,
  metrics: () => ({ rss_mb: Math.round(process.memoryUsage().rss / 1e6) }),
  processes: () => [{ name: "main", status: "läuft", pid: process.pid }],
  commands: {
    "cache.clear": { description: "Cache leeren", run: async () => ({ cleared: true }) },
  },
  saveKey: (k) => fs.writeFileSync(".nexus-key", k),   // automatische Rotation
  onError: (e) => console.warn("Nexus:", e.message),
});
await nexus.start();
nexus.log("info", "App gestartet");
process.on("SIGTERM", () => nexus.stop());
`;
}

function pySnippet() {
  return `# Datei kopieren: ${SDK_PY}
import os, atexit
from nexus_app import NexusApp

nexus = NexusApp(
    key=os.environ.get("NEXUS_APP_KEY"),
    version="1.0.0", platform="windows",
    metrics=lambda: {"queue": 0},
    processes=lambda: [{"name": "main", "status": "läuft", "pid": os.getpid()}],
    key_file=".nexus-key",          # automatische Rotation
)

@nexus.command("cache.clear", description="Cache leeren")
def cache_clear(params):
    return {"cleared": True}

nexus.start()
nexus.log("info", "App gestartet")
atexit.register(nexus.stop)
`;
}

function curlSnippet(key) {
  return `# 1) Anmelden + kalibrieren → liefert "token": "nxa_…"
curl -s -X POST ${API}/connect \\
  -H "Authorization: Bearer ${key}" -H "Content-Type: application/json" \\
  -d '{"manifest":{"version":"0.0.1","platform":"curl","commands":[{"name":"hallo","description":"Test"}]}}'

# 2) Heartbeat mit dem Token aus Schritt 1
curl -s -X POST ${API}/heartbeat -H "Authorization: Bearer nxa_…" \\
  -d '{"metrics":{"test":1},"processes":[{"name":"curl","status":"läuft"}]}'
`;
}

// ---------------- Detailseite ----------------
async function detail(id) {
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const [app, keys, cmds, logs, data, hist] = await Promise.all([
    q(sb.from("nx_apps").select("*").eq("id", id).maybeSingle()),
    q(sb.from("nx_app_keys").select("id,kind,prefix,scopes,auto_rotate,parent_id,created_at,expires_at,last_used_at,revoked_at").eq("app_id", id).order("created_at", { ascending: false }).limit(60)),
    q(sb.from("nx_app_commands").select("id,action,params,status,message,result,created_at,picked_at,done_at").eq("app_id", id).order("created_at", { ascending: false }).limit(50)),
    q(sb.from("nx_app_logs").select("id,at,level,source,message,data").eq("app_id", id).order("at", { ascending: false }).limit(300)),
    q(sb.from("nx_app_data").select("key,value,updated_at").eq("app_id", id).order("key")),
    q(sb.from("nx_app_metrics").select("at,data").eq("app_id", id).gt("at", since).order("at").limit(400)),
  ]);
  if (!app) return h("div", h("div.page-head", h("div", h("h1", "App nicht gefunden"))), h("a.btn", { href: "#/apps" }, icon("chevronL"), "Zur Übersicht"));
  const st = liveStatus(app);
  const caps = app.capabilities || {};
  const errs24 = logs.filter((l) => l.level === "error" && Date.now() - new Date(l.at).getTime() < 86400_000).length;
  const openCmds = cmds.filter((c) => ["offen", "abgeholt"].includes(c.status)).length;

  const head = h("div.page-head",
    h("div", h("a.faint", { href: "#/apps", style: { fontSize: "12.5px" } }, "← Apps"),
      h("h1", { style: { display: "flex", alignItems: "center", gap: "10px" } }, app.name, badgeFor(app)),
      h("p", [app.description, app.last_seen ? `Heartbeat ${fmtAgo(app.last_seen)}` : "Noch nie verbunden", app.version ? `v${app.version}` : null, app.platform, app.host].filter(Boolean).join(" · "))),
    h("div.row", { style: { flexWrap: "wrap" } },
      /creator suite/i.test(app.name || "") ? h("a.btn.primary", { href: "#/kinetz" }, icon("cpu"), "KI-Netz · Creator Suite") : null,
      h("button.btn", { onclick: () => sendCommand(app, { name: "ping", description: "Erreichbarkeit prüfen", params: {} }) }, icon("zap"), "Ping"),
      h("button.btn", { onclick: () => editApp(app) }, icon("edit"), "Bearbeiten"),
      h("button.btn", { onclick: () => lockApp(app) }, icon("lock"), "Notaus"),
      h("button.btn.danger", { onclick: () => deleteApp(app) }, icon("trash"))));

  const tabs = [
    ["overview", "Übersicht", () => overview(app, hist, errs24, openCmds)],
    ["commands", `Befehle${openCmds ? ` (${openCmds})` : ""}`, () => commandsTab(app, cmds)],
    ["logs", `Logs${errs24 ? ` (${errs24} Fehler)` : ""}`, () => logsTab(logs)],
    ["data", `Daten (${data.length})`, () => dataTab(data, caps)],
    ["keys", "Schlüssel", () => keysTab(app, keys)],
    ["embed", "Einbau", () => h("section.card", h("div.card-body.stack", { style: { gap: "12px" } },
      h("p.muted", { style: { margin: 0 } }, "Den Prompt in Claude Code im Projekt der App einfügen. Den Schlüssel bekommst du unter „Schlüssel“ (neu erzeugen), weil Nexus ihn nur einmal anzeigt."),
      embedTabs(app, null)))],
  ];
  if (!tabs.some((t) => t[0] === lastTab)) lastTab = "overview";
  const body = h("div");
  const bar = h("div.tabs");
  const show = (tid) => { lastTab = tid; bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === tid)); clear(body, tabs.find((t) => t[0] === tid)[2]()); };
  tabs.forEach(([tid, label]) => bar.append(h("button", { type: "button", dataset: { id: tid }, onclick: () => show(tid) }, label)));
  show(lastTab);
  return h("div", head,
    st.key === "neu" ? h("div.banner", icon("info"), h("div", "Die App hat sich noch nicht gemeldet. Unter „Einbau“ findest du den Prompt für Claude Code, unter „Schlüssel“ erzeugst du bei Bedarf einen neuen Schlüssel.")) : null,
    st.key === "offline" && app.last_seen ? h("div.banner.bad", icon("alert"), h("div", `Kein Heartbeat seit ${fmtAgo(app.last_seen)}. ${app.status_text || "App beendet, abgestürzt oder ohne Netz."}`)) : null,
    app.status_text && ["warnung", "fehler"].includes(st.key) ? h("div.banner", { class: st.key === "fehler" ? "bad" : "warn" }, icon("alert"), h("div", app.status_text)) : null,
    bar, body);
}

function overview(app, hist, errs24, openCmds) {
  const caps = app.capabilities || {};
  const defs = Object.fromEntries((caps.metrics || []).map((m) => [m.name, m]));
  const metrics = Object.entries(app.metrics || {});
  const procs = Array.isArray(app.processes) ? app.processes : [];
  const series = (k) => hist.map((x) => Number(x.data?.[k])).filter((v) => Number.isFinite(v));
  return h("div.stack", { style: { gap: "16px" } },
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 180px), 1fr))" } },
      stat("Status", liveStatus(app).label, { ic: "activity", sub: app.last_seen ? `zuletzt ${fmtAgo(app.last_seen)}` : "" }),
      stat("Takt", `${app.poll_seconds} s`, { ic: "clock", sub: app.calibrated_at ? `kalibriert ${fmtAgo(app.calibrated_at)}` : "nicht kalibriert" }),
      stat("Fehler (24 h)", fmtNum(errs24), { ic: "alert" }),
      stat("Offene Befehle", fmtNum(openCmds), { ic: "terminal", sub: `${(caps.commands || []).length} bekannt` })),
    h("section.card", h("div.card-head", h("h3", "Kennzahlen"), h("span.faint", { style: { fontSize: "12px" } }, "Verlauf: letzte 6 Stunden")),
      h("div.card-body", metrics.length ? h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 200px), 1fr))" } }, metrics.map(([k, v]) => {
        const d = defs[k] || {};
        const s = typeof v === "number" ? series(k) : [];
        return h("div.card", { style: { padding: "12px" } }, h("div.faint", { style: { fontSize: "12px" } }, d.label || k),
          h("div", { style: { fontSize: "20px", fontWeight: 650 } }, fmtVal(v), d.unit ? h("small.faint", ` ${d.unit}`) : null),
          s.length > 1 ? sparkline(s, { height: 30 }) : null);
      })) : h("div.faint", "Noch keine Kennzahlen gemeldet."))),
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 360px), 1fr))" } },
      h("section.card", h("div.card-head", h("h3", `Prozesse (${procs.length})`)), h("div.card-body.list", procs.length ? procs.map((p) =>
        h("div.list-item", h("span.dot", { class: /fehler|error|dead|stop|crash/i.test(String(p.status)) ? "bad" : /warn|wait|wart|idle|paus/i.test(String(p.status)) ? "warn" : "ok" }),
          h("div.li-main", h("div.li-title", String(p.name ?? "?")),
            h("div.li-sub", [p.status, p.pid ? `PID ${p.pid}` : null, p.cpu != null ? `CPU ${p.cpu} %` : null, p.memoryMb != null ? `${fmtNum(p.memoryMb)} MB` : null, p.detail].filter(Boolean).join(" · "))))) : [h("div.faint", "Keine Prozesse gemeldet.")])),
      h("section.card", h("div.card-head", h("h3", "Fähigkeiten (kalibriert)")), h("div.card-body.stack", { style: { gap: "10px" } },
        h("div", h("div.faint", { style: { fontSize: "12px" } }, "Befehle"), (caps.commands || []).length ? h("div.row", { style: { flexWrap: "wrap", gap: "6px", marginTop: "4px" } }, caps.commands.map((c) => h("span.chip", { title: c.description || "" }, c.name))) : h("div.faint", "keine")),
        h("div", h("div.faint", { style: { fontSize: "12px" } }, "Kennzahlen"), h("div", (caps.metrics || []).map((m) => m.label || m.name).join(", ") || "–")),
        h("div", h("div.faint", { style: { fontSize: "12px" } }, "Daten"), h("div", (caps.data || []).map((m) => m.label || m.name).join(", ") || "–")),
        (caps.links || []).length ? h("div.row", { style: { flexWrap: "wrap", gap: "8px" } }, caps.links.map((l) => h("a.btn.sm", { href: l.url, target: "_blank", rel: "noopener noreferrer" }, icon("external"), l.label || "Link"))) : null))));
}
const fmtVal = (v) => (typeof v === "number" ? (Number.isInteger(v) ? fmtNum(v) : v.toLocaleString("de-DE", { maximumFractionDigits: 2 })) : typeof v === "boolean" ? (v ? "ja" : "nein") : v === null ? "–" : typeof v === "object" ? JSON.stringify(v).slice(0, 40) : String(v).slice(0, 40));

// ---------------- Befehle ----------------
function commandsTab(app, cmds) {
  const known = [{ name: "ping", description: "Erreichbarkeit prüfen (immer verfügbar)", params: {} }, ...((app.capabilities || {}).commands || [])];
  return h("div.stack", { style: { gap: "16px" } },
    h("section.card", h("div.card-head", h("h3", "Befehl senden")), h("div.card-body.list", known.map((c) =>
      h("div.list-item", icon(c.danger ? "alert" : "terminal"), h("div.li-main", h("div.li-title", c.name), h("div.li-sub", c.description || (Object.keys(c.params || {}).length ? `Parameter: ${Object.keys(c.params).join(", ")}` : ""))),
        h("button.btn.sm", { class: c.danger ? "danger" : "", onclick: () => sendCommand(app, c) }, icon("send"), "Ausführen"))))),
    h("section.card", h("div.card-head", h("h3", "Verlauf")), h("div.card-body.list", cmds.length ? cmds.map((c) => {
      const [t, cls] = CMD_STATUS[c.status] || [c.status, "b-idle"];
      return h("div.list-item", h("span.badge", { class: cls }, t),
        h("div.li-main", h("div.li-title", c.action, Object.keys(c.params || {}).length ? h("span.faint", ` ${JSON.stringify(c.params).slice(0, 80)}`) : null),
          h("div.li-sub", [fmtDateTime(c.created_at), c.message, c.result != null ? `Ergebnis: ${JSON.stringify(c.result).slice(0, 160)}` : null].filter(Boolean).join(" · "))),
        c.status === "offen" ? h("button.btn.sm.ghost", { onclick: async () => { try { await rpc("nx_app_command_cancel", { p_id: c.id }); toast("Abgebrochen"); refresh(); } catch (e) { toastErr(e); } } }, "Abbrechen") : null);
    }) : [h("div.faint", "Noch keine Befehle gesendet.")])));
}

function sendCommand(app, c) {
  const params = Object.entries(c.params || {});
  const go = async (p) => {
    await rpc("nx_app_command", { p_app: app.id, p_action: c.name, p_params: p, p_ttl_minutes: 60 });
    toast(`„${c.name}“ gesendet – die App holt ihn beim nächsten Heartbeat ab (alle ${app.poll_seconds} s)`, "ok", 5000);
    lastTab = "commands"; refresh();
  };
  if (!params.length && !c.danger) return go({}).catch(toastErr);
  formModal(`Befehl „${c.name}“`, [
    ...params.map(([k, d]) => d.options?.length
      ? { name: k, label: k, type: "select", options: d.options.map((o) => [String(o), String(o)]), value: d.default ?? "", hint: d.description, required: d.required }
      : d.type === "boolean" ? { name: k, label: `${k}${d.description ? ` – ${d.description}` : ""}`, type: "checkbox", value: !!d.default }
      : { name: k, label: k, type: d.type === "json" ? "textarea" : d.type === "number" ? "number" : "text", value: d.default ?? "", hint: d.description, required: d.required, max: 4000, ai: false }),
    ...(c.danger ? [{ name: "__ok", label: "Ich weiß, dass dieser Befehl etwas Wichtiges verändert", type: "checkbox" }] : []),
  ], async (v) => {
    if (c.danger && !v.__ok) throw new Error("Bitte bestätigen");
    const p = {};
    for (const [k, d] of params) {
      let x = v[k];
      if (d.type === "number") x = x === "" ? null : Number(x);
      if (d.type === "json" && x) { try { x = JSON.parse(x); } catch { throw new Error(`${k}: kein gültiges JSON`); } }
      if (x !== "" && x !== null) p[k] = x;
    }
    await go(p);
  }, { submit: "Senden" });
}

// ---------------- Logs ----------------
function logsTab(logs) {
  let level = "all", text = "";
  const listBox = h("div.card-body.list");
  const render = () => {
    const f = logs.filter((l) => (level === "all" || l.level === level) && (!text || `${l.message} ${l.source || ""}`.toLowerCase().includes(text)));
    clear(listBox, f.length ? f.slice(0, 300).map((l) => {
      const [t, d] = LEVEL[l.level] || [l.level, "idle"];
      return h("div.list-item", { title: t }, h("span.dot", { class: d }),
        h("div.li-main", h("div.li-title", { style: { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } }, l.message),
          h("div.li-sub", [fmtDateTime(l.at), l.source, l.data ? JSON.stringify(l.data).slice(0, 200) : null].filter(Boolean).join(" · "))));
    }) : [h("div.faint", "Keine Logs.")]);
  };
  const seg = h("div.seg", [["all", "Alle"], ["error", "Fehler"], ["warn", "Warnungen"], ["info", "Info"], ["debug", "Debug"]].map(([k, t]) =>
    h("button", { type: "button", class: k === level ? "on" : "", onclick: (e) => { level = k; seg.querySelectorAll("button").forEach((b) => b.classList.remove("on")); e.currentTarget.classList.add("on"); render(); } }, t)));
  const search = h("input.input", { placeholder: "Logs durchsuchen …", style: { maxWidth: "260px" }, oninput: (e) => { text = e.target.value.toLowerCase(); render(); } });
  render();
  return h("section.card", h("div.card-head", h("h3", "Logs"), h("div.row", { style: { gap: "8px", flexWrap: "wrap" } }, seg, search)), listBox,
    h("div.faint", { style: { fontSize: "12px", padding: "0 16px 12px" } }, "Logs werden 14 Tage aufbewahrt."));
}

// ---------------- Daten ----------------
function dataTab(rows, caps) {
  const defs = Object.fromEntries((caps.data || []).map((d) => [d.name, d]));
  return h("section.card", h("div.card-head", h("h3", "Daten der App")), h("div.card-body.list", rows.length ? rows.map((r) =>
    h("details.list-item", { style: { display: "block" } },
      h("summary", { style: { cursor: "pointer", display: "flex", gap: "10px", alignItems: "baseline" } }, h("strong", defs[r.key]?.label || r.key),
        h("span.faint", { style: { fontSize: "12px" } }, `${typeof r.value === "object" && r.value !== null ? (Array.isArray(r.value) ? `${r.value.length} Einträge` : "Objekt") : fmtVal(r.value)} · ${fmtAgo(r.updated_at)}`)),
      h("pre.code", { style: { marginTop: "8px", maxHeight: "300px", overflow: "auto" } }, JSON.stringify(r.value, null, 2)))) : [h("div.faint", "Die App hat noch keine Daten gespeichert.")]));
}

// ---------------- Schlüssel ----------------
function keysTab(app, keys) {
  const now = Date.now();
  const state = (k) => k.revoked_at ? ["Widerrufen", "b-bad"] : k.expires_at && new Date(k.expires_at).getTime() < now ? ["Abgelaufen", "b-idle"] : k.expires_at && k.kind === "connect" ? ["Läuft aus", "b-warn"] : ["Aktiv", "b-ok"];
  const connect = keys.filter((k) => k.kind === "connect");
  const sessions = keys.filter((k) => k.kind === "session" && !k.revoked_at && (!k.expires_at || new Date(k.expires_at).getTime() > now));
  const row = (k) => {
    const [t, cls] = state(k);
    return h("div.list-item", icon("key"), h("div.li-main", h("div.li-title", h("code", `${k.prefix}…`), " ", h("span.badge", { class: cls }, t)),
      h("div.li-sub", [`erstellt ${fmtDateTime(k.created_at)}`, k.expires_at ? `gültig bis ${fmtDateTime(k.expires_at)}` : "ohne Ablauf", k.last_used_at ? `genutzt ${fmtAgo(k.last_used_at)}` : "noch nie genutzt", `Rechte: ${k.scopes.join(", ")}`, k.kind === "connect" && k.auto_rotate ? "rotiert automatisch" : null].filter(Boolean).join(" · "))),
      !k.revoked_at && !(k.expires_at && new Date(k.expires_at).getTime() < now) ? h("button.btn.sm.danger", { onclick: () => revokeKey(k) }, "Widerrufen") : null);
  };
  return h("div.stack", { style: { gap: "16px" } },
    h("section.card", h("div.card-head", h("h3", "Verbindungsschlüssel"),
      h("div.row", h("button.btn.sm.primary", { onclick: () => rotateKey(app) }, icon("refresh"), "Neuen Schlüssel erzeugen"))),
      h("div.card-body", h("p.muted", { style: { marginTop: 0, fontSize: "13px" } }, "Der Verbindungsschlüssel steht in der App (NEXUS_APP_KEY). Ein neuer Schlüssel ersetzt den alten; der alte gilt auf Wunsch noch eine Übergangszeit, damit die App ohne Ausfall umgestellt werden kann."),
        h("div.list", connect.length ? connect.map(row) : [h("div.faint", "Kein Schlüssel.")]))),
    h("section.card", h("div.card-head", h("h3", "Display-Schlüssel (nur lesen)"),
      h("div.row", h("button.btn.sm", { onclick: () => displayKey(app) }, icon("plus"), "Display-Schlüssel erzeugen"))),
      h("div.card-body", h("p.muted", { style: { marginTop: 0, fontSize: "13px" } }, "Für Anzeigen wie das Claude-Status-Display: liest Status, Kennzahlen, Prozesse und Hinweise dieser App, kann aber nichts senden oder steuern. Erscheint oben bei den Verbindungsschlüsseln mit dem Recht „display“ und lässt sich dort widerrufen."))),
    h("section.card", h("div.card-head", h("h3", `Aktive Sitzungen (${sessions.length})`)),
      h("div.card-body", h("p.muted", { style: { marginTop: 0, fontSize: "13px" } }, "Sitzungs-Tokens (nxa_…) entstehen beim Anmelden, gelten 24 Stunden und erneuern sich beim Heartbeat selbst."),
        h("div.list", sessions.length ? sessions.slice(0, 10).map(row) : [h("div.faint", "Keine aktive Sitzung.")]))));
}

function rotateKey(app) {
  formModal("Neuen Verbindungsschlüssel erzeugen", [
    { name: "grace", label: "Alter Schlüssel gilt noch", type: "select", value: "24", options: [["0", "nicht mehr (sofort sperren)"], ["1", "1 Stunde"], ["24", "24 Stunden"], ["168", "7 Tage"]] },
  ], async (v) => {
    const r = await rpc("nx_app_key_rotate", { p_app: app.id, p_grace_hours: Number(v.grace) });
    showKey(app, r.key, refresh);
  }, { submit: "Erzeugen" });
}
async function displayKey(app) {
  try {
    const r = await rpc("nx_app_display_key", { p_app: app.id });
    const url = `https://jrn1401.github.io/jopml-nexus/claude-display/#key=${r.key}`;
    const m = modal(`Display-Schlüssel für ${app.name}`, h("div.stack", { style: { gap: "12px" } },
      h("div.banner.warn", icon("lock"), h("div", h("b", "Nur jetzt sichtbar. "), "Der Schlüssel kann nur lesen. Trotzdem nicht öffentlich teilen.")),
      codeBlock("Display-Schlüssel", r.key),
      codeBlock("Web-Anzeige (Handy, Tablet, Browser)", url),
      codeBlock("ESP32 (secrets.h)", `#define NEXUS_DISPLAY_KEY "${r.key}"\n`)), {
      wide: true, onClose: refresh,
      foot: [h("a.btn", { href: url, target: "_blank", rel: "noopener noreferrer" }, icon("external"), "Anzeige öffnen"), h("button.btn.primary", { onclick: () => m.close() }, "Fertig")],
    });
  } catch (e) { toastErr(e); }
}
async function revokeKey(k) {
  if (!(await confirmDialog("Schlüssel widerrufen?", k.kind === "connect" ? "Die App kann sich mit diesem Schlüssel nicht mehr anmelden. Alle daraus entstandenen Sitzungen enden sofort." : "Die Sitzung endet sofort. Die App meldet sich mit ihrem Verbindungsschlüssel neu an.", { ok: "Widerrufen" }))) return;
  try { await rpc("nx_app_key_revoke", { p_key: k.id }); toast("Widerrufen"); refresh(); } catch (e) { toastErr(e); }
}
async function lockApp(app) {
  if (!(await confirmDialog("Notaus: App sperren?", "Alle Schlüssel und Sitzungen dieser App werden sofort widerrufen. Die App kann Nexus nicht mehr erreichen, bis du einen neuen Schlüssel erzeugst und einbaust.", { ok: "Sperren" }))) return;
  try { await rpc("nx_app_lock", { p_app: app.id }); toast("App gesperrt"); refresh(); } catch (e) { toastErr(e); }
}
function editApp(app) {
  formModal("App bearbeiten", [
    { name: "name", label: "Name", value: app.name, required: true, max: 80 },
    { name: "description", label: "Beschreibung", type: "textarea", rows: 2, value: app.description || "", max: 500, ai: false },
  ], async (v) => { await rpc("nx_app_update", { p_app: app.id, p_name: v.name, p_description: v.description }); refresh(); });
}
async function deleteApp(app) {
  if (!(await confirmDialog(`„${app.name}“ löschen?`, "Die App, alle Schlüssel, Logs, Daten und Befehle werden endgültig gelöscht.", { ok: "Löschen" }))) return;
  try { await q(sb.from("nx_apps").delete().eq("id", app.id)); toast("Gelöscht"); location.hash = "#/apps"; } catch (e) { toastErr(e); }
}
const refresh = () => window.dispatchEvent(new Event("hashchange"));
