#!/usr/bin/env node
// JOPML Nexus – Claude-Status für das Status-Display.
//
// Läuft auf dem Rechner, auf dem Claude Code läuft (Windows, macOS, Linux; Node 18+, keine Pakete nötig).
// Claude Code ruft dieses Skript an zwei Stellen auf:
//   • als Statuszeile (statusLine)  → liefert Modell, Kontextfüllung, Kosten und das Nutzungskontingent
//                                     (rate_limits: 5-Stunden- und 7-Tage-Fenster, nur Pro/Max/Ultra)
//   • als Hook (hooks)              → liefert Aufgabe (Prompt), laufendes Werkzeug, Aufgabenliste (Fortschritt),
//                                     „wartet auf dich“ (Notification) und „fertig“ (Stop)
// Daraus baut es einen Gesamtstatus über alle offenen Claude-Code-Sitzungen und schickt ihn als Heartbeat
// an die Nexus App-Zentrale (Edge Function nx-apps). Das Display liest ihn dort mit einem Display-Schlüssel.
//
// Befehle:
//   node nexus-claude-status.mjs install nxk_…   Schlüssel speichern und Claude Code einrichten (~/.claude/settings.json)
//   node nexus-claude-status.mjs uninstall       Einträge wieder aus settings.json entfernen
//   node nexus-claude-status.mjs test            Verbindung prüfen und einen Test-Heartbeat senden
//   node nexus-claude-status.mjs statusline      (von Claude Code aufgerufen)
//   node nexus-claude-status.mjs hook            (von Claude Code aufgerufen)
//
// Datenschutz: Gesendet werden Projektname, Modell, Kennzahlen und – abschaltbar in config.json – der Anfang
// deines Prompts (sendPrompt) und das laufende Werkzeug (sendTool). Keine Dateiinhalte, keine Antworten.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
const VERSION = "1.0.0";
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const DIR = process.env.NEXUS_STATUS_DIR || path.join(CLAUDE_DIR, "nexus-status");
const SESS = path.join(DIR, "sessions");
const CFG_FILE = path.join(DIR, "config.json");
const TOKEN_FILE = path.join(DIR, "token.json");
const QUEUE_FILE = path.join(DIR, "events.jsonl");
const DIRTY_FILE = path.join(DIR, "dirty");
const LOCK_DIR = path.join(DIR, "push.lock");
const DEFAULT_API = "https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps";
const POLL_SECONDS = 120;          // Nexus setzt die App nach 3 × 120 s ohne Heartbeat auf offline
const KEEP_H = 12;                 // Sitzungen ohne Lebenszeichen so lange behalten
const DONE_KEEP_MIN = 90;          // fertige Sitzungen so lange in der Liste zeigen

// ---------------- kleine Helfer ----------------
const now = () => Date.now();
const mkdirp = (d) => fs.mkdirSync(d, { recursive: true });
function readJson(f, fb = null) { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } }
function writeJson(f, o) {
  mkdirp(path.dirname(f));
  const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(o));
  fs.renameSync(tmp, f);
}
const short = (s, n) => {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+/g, " ").trim();
  return t ? (t.length > n ? t.slice(0, n - 1) + "…" : t) : null;
};
const safeId = (s) => String(s || "unbekannt").replace(/[^\w.-]/g, "_").slice(0, 80);
const config = () => ({ api: DEFAULT_API, sendPrompt: true, sendTool: true, ...(readJson(CFG_FILE, {}) || {}) });
async function stdin() {
  if (process.stdin.isTTY) return "";
  let raw = "";
  for await (const c of process.stdin) raw += c;
  return raw;
}

// ---------------- Sitzungs-Zustand ----------------
function sessFile(id) { return path.join(SESS, safeId(id) + ".json"); }
function loadSession(id) { return readJson(sessFile(id), null) || { id, created: now(), state: "bereit", todos: null, tasks: {} }; }
function saveSession(s) { s.updated = now(); writeJson(sessFile(s.id), s); }
function queueEvent(level, message, source) {
  mkdirp(DIR);
  fs.appendFileSync(QUEUE_FILE, JSON.stringify({ level, message: short(message, 400), source, at: new Date().toISOString() }) + "\n");
}
const projectName = (cwd) => (cwd ? path.basename(cwd) : null);

function describeTool(name, input = {}) {
  if (!name) return null;
  const i = input || {};
  const base = (p) => (typeof p === "string" ? path.basename(p) : null);
  let what = null;
  if (name === "Bash" || name === "PowerShell") what = i.description || i.command;
  else if (["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].includes(name)) what = base(i.file_path || i.notebook_path);
  else if (name === "Grep" || name === "Glob") what = i.pattern;
  else if (name === "WebSearch") what = i.query;
  else if (name === "WebFetch") { try { what = new URL(i.url).hostname; } catch { what = null; } }
  else if (name === "Task" || name === "Agent") what = i.description;
  const label = name.startsWith("mcp__") ? name.split("__").slice(1).join(" · ") : name;
  return short(what ? `${label}: ${what}` : label, 70);
}

function todosFrom(list) {
  if (!Array.isArray(list) || !list.length) return null;
  const done = list.filter((t) => t?.status === "completed").length;
  const cur = list.find((t) => t?.status === "in_progress");
  return { done, total: list.length, current: short(cur?.activeForm || cur?.content || cur?.subject, 80) };
}
function todosFromTasks(tasks) {
  const list = Object.values(tasks || {}).filter((t) => t.status !== "deleted");
  if (!list.length) return null;
  const done = list.filter((t) => t.status === "completed").length;
  const cur = list.find((t) => t.status === "in_progress");
  return { done, total: list.length, current: short(cur?.activeForm || cur?.subject, 80) };
}

function applyHook(ev, cfg) {
  const id = ev.session_id;
  if (!id) return false;
  const evName = ev.hook_event_name;
  if (evName === "SessionEnd") { try { fs.unlinkSync(sessFile(id)); } catch { /* schon weg */ } return true; }
  const s = loadSession(id);
  if (ev.cwd) { s.cwd = ev.cwd; s.project = s.project || projectName(ev.cwd); }
  switch (evName) {
    case "SessionStart":
      s.state = "bereit"; s.tool = null;
      break;
    case "UserPromptSubmit":
      s.state = "arbeitet"; s.tool = null; s.waiting = null; s.started_task = now();
      if (cfg.sendPrompt) s.task = short(String(ev.prompt || "").split("\n").find((l) => l.trim()) || "", 90);
      else s.task = "Neue Aufgabe";
      // neue Aufgabe = neuer Plan; ein alter, fertiger Plan zählt nicht mehr
      if (s.todos && s.todos.done >= s.todos.total) { s.todos = null; s.tasks = {}; }
      break;
    case "PreToolUse":
      s.state = "arbeitet"; s.waiting = null;
      s.tool = cfg.sendTool ? describeTool(ev.tool_name, ev.tool_input) : short(ev.tool_name, 40);
      break;
    case "PostToolUse": {
      const n = ev.tool_name, inp = ev.tool_input || {}, res = ev.tool_response || {};
      if (n === "TodoWrite") s.todos = todosFrom(inp.todos);
      else if (n === "TaskCreate") {
        const tid = String(res?.task?.id ?? res?.id ?? res?.taskId ?? `n${Object.keys(s.tasks || {}).length + 1}`);
        s.tasks = { ...(s.tasks || {}), [tid]: { subject: short(inp.subject, 80), activeForm: short(inp.activeForm, 80), status: "pending" } };
        s.todos = todosFromTasks(s.tasks);
      } else if (n === "TaskUpdate" && inp.taskId != null) {
        const tid = String(inp.taskId);
        const t = (s.tasks ||= {})[tid] || (s.tasks[tid] = { subject: null, status: "pending" });
        if (inp.status) t.status = inp.status;
        if (inp.subject) t.subject = short(inp.subject, 80);
        if (inp.activeForm) t.activeForm = short(inp.activeForm, 80);
        s.todos = todosFromTasks(s.tasks);
      }
      break;
    }
    case "Notification": {
      const msg = short(ev.message || "Claude wartet auf dich", 200);
      if (ev.notification_type === "idle_prompt" || /waiting for your input/i.test(msg)) {
        if (s.state !== "fertig") s.state = "bereit";
      } else {
        s.state = "wartet"; s.waiting = msg;
        queueEvent("warn", `${s.name || s.project || "Claude"}: ${msg}`, "claude");
      }
      break;
    }
    case "Stop":
      if (s.state === "arbeitet" || s.state === "wartet") {
        const mins = s.started_task ? Math.round((now() - s.started_task) / 60000) : null;
        queueEvent("info", `${s.name || s.project || "Claude"} fertig${mins != null ? ` nach ${mins} min` : ""}${s.task ? `: ${s.task}` : ""}`, "claude");
      }
      s.state = "fertig"; s.tool = null; s.waiting = null; s.finished = now();
      break;
    case "SubagentStop":
      break;
    default:
      return false;
  }
  saveSession(s);
  return true;
}

function applyStatusline(j) {
  const id = j.session_id;
  if (!id) return null;
  const s = loadSession(id);
  s.cwd = j.workspace?.current_dir || j.cwd || s.cwd;
  s.project = projectName(j.workspace?.project_dir || s.cwd) || s.project;
  if (j.session_name) s.name = short(j.session_name, 60);
  s.model = j.model?.display_name || s.model;
  const cw = j.context_window || {};
  if (typeof cw.used_percentage === "number") s.context_pct = Math.round(cw.used_percentage);
  if (typeof j.cost?.total_cost_usd === "number") s.cost_usd = Math.round(j.cost.total_cost_usd * 100) / 100;
  const rl = j.rate_limits;
  if (rl && typeof rl === "object") {
    s.rate = {
      five_hour: rl.five_hour ? { pct: Math.round(rl.five_hour.used_percentage), resets_at: rl.five_hour.resets_at } : null,
      seven_day: rl.seven_day ? { pct: Math.round(rl.seven_day.used_percentage), resets_at: rl.seven_day.resets_at } : null,
      spend: rl.spend_limit ? { pct: Math.round(rl.spend_limit.used_percentage), resets_at: rl.spend_limit.resets_at, used_usd: rl.spend_limit.used_usd ?? null, limit_usd: rl.spend_limit.limit_usd ?? null } : null,
      at: now(),
    };
  }
  s.seen = now();
  saveSession(s);
  return s;
}

// ---------------- Gesamtstatus bauen ----------------
const RANK = { wartet: 0, arbeitet: 1, bereit: 2, fertig: 3 };
export function buildStatus(sessions, t = now()) {
  const live = sessions.filter((s) => t - (s.updated || 0) < KEEP_H * 3600_000)
    .filter((s) => s.state !== "fertig" || t - (s.finished || s.updated || 0) < DONE_KEEP_MIN * 60_000);
  // „arbeitet“ ohne Lebenszeichen seit 20 min → vermutlich abgebrochen
  for (const s of live) if (s.state === "arbeitet" && t - (s.updated || 0) > 20 * 60_000) s.state = "bereit";
  live.sort((a, b) => (RANK[a.state] ?? 9) - (RANK[b.state] ?? 9) || (b.updated || 0) - (a.updated || 0));
  const main = live[0] || null;
  const rateSrc = sessions.filter((s) => s.rate).sort((a, b) => (b.rate.at || 0) - (a.rate.at || 0))[0];
  const rate = rateSrc?.rate || null;
  const fresh = (w) => (w && (!w.resets_at || w.resets_at * 1000 > t) ? w : null);
  const r5 = fresh(rate?.five_hour), r7 = fresh(rate?.seven_day);
  const pct = (td) => (td && td.total ? Math.round((td.done / td.total) * 100) : null);
  const waiting = live.filter((s) => s.state === "wartet").length;
  const working = live.filter((s) => s.state === "arbeitet").length;
  const stateText = { wartet: "Wartet auf dich", arbeitet: "Arbeitet", bereit: "Bereit", fertig: "Fertig" };
  const label = (s) => s.name || s.project || "Claude";
  const metrics = {
    state: main?.state || "bereit",
    project: main ? label(main) : null,
    task: main?.task || null,
    tool: main?.state === "arbeitet" ? main.tool || null : null,
    waiting_for: main?.state === "wartet" ? main.waiting || null : null,
    progress: pct(main?.todos),
    todo_done: main?.todos?.done ?? null,
    todo_total: main?.todos?.total ?? null,
    todo_current: main?.todos?.current ?? null,
    model: main?.model || null,
    context_pct: main?.context_pct ?? null,
    quota_5h: r5?.pct ?? null,
    quota_5h_reset: r5?.resets_at ? new Date(r5.resets_at * 1000).toISOString() : null,
    quota_7d: r7?.pct ?? null,
    quota_7d_reset: r7?.resets_at ? new Date(r7.resets_at * 1000).toISOString() : null,
    spend_pct: rate?.spend?.pct ?? null,
    cost_usd: Math.round(live.reduce((a, s) => a + (s.cost_usd || 0), 0) * 100) / 100,
    sessions: live.length,
    sessions_working: working,
    sessions_waiting: waiting,
    task_started: main?.started_task ? new Date(main.started_task).toISOString() : null,
  };
  const processes = live.slice(0, 12).map((s) => ({
    name: label(s), project: s.project || label(s), status: s.state, task: s.task || null, tool: s.state === "arbeitet" ? s.tool || null : null,
    progress: pct(s.todos), todo: s.todos ? `${s.todos.done}/${s.todos.total}` : null, model: s.model || null,
    todo_current: s.todos?.current || null, waiting_for: s.state === "wartet" ? s.waiting || null : null,
    context_pct: s.context_pct ?? null, cost_usd: s.cost_usd ?? null,
    task_started: s.started_task ? new Date(s.started_task).toISOString() : null, updated: new Date(s.updated || t).toISOString(),
  }));
  const status = waiting ? "warnung" : "online";
  const status_text = main
    ? short(`${stateText[main.state] || main.state} · ${label(main)}${main.task ? `: ${main.task}` : ""}`, 290)
    : "Keine offene Claude-Sitzung";
  return { status, status_text, metrics, processes, version: VERSION };
}

function allSessions() {
  let files = [];
  try { files = fs.readdirSync(SESS).filter((f) => f.endsWith(".json")); } catch { return []; }
  const out = [];
  for (const f of files) {
    const s = readJson(path.join(SESS, f), null);
    if (!s) continue;
    if (now() - (s.updated || 0) > 3 * KEEP_H * 3600_000) { try { fs.unlinkSync(path.join(SESS, f)); } catch { /* egal */ } continue; }
    out.push(s);
  }
  return out;
}

// ---------------- Nexus-Verbindung ----------------
async function call(cfg, p, body, token) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10_000);
  try {
    const r = await fetch(cfg.api + p, {
      method: "POST", signal: ctl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    let j = null; try { j = await r.json(); } catch { j = null; }
    return { status: r.status, body: j };
  } finally { clearTimeout(timer); }
}
async function connect(cfg) {
  const manifest = {
    version: VERSION, platform: `Claude Code · ${process.platform}`, host: os.hostname(), poll_seconds: POLL_SECONDS,
    metrics: [
      { name: "quota_5h", label: "Kontingent 5 h", unit: "%" }, { name: "quota_7d", label: "Kontingent 7 Tage", unit: "%" },
      { name: "progress", label: "Fortschritt", unit: "%" }, { name: "context_pct", label: "Kontext", unit: "%" },
      { name: "sessions_working", label: "Sitzungen aktiv" }, { name: "cost_usd", label: "Kosten (Schätzung)", unit: "$" },
    ],
    links: [{ label: "Status-Display", url: "https://jrn1401.github.io/jopml-nexus/claude-display/" }],
  };
  const r = await call(cfg, "/connect", { manifest, can_store_key: false }, cfg.key);
  if (r.status !== 200 || !r.body?.token) throw new Error(`Anmeldung bei Nexus fehlgeschlagen (${r.status}: ${r.body?.error || "keine Antwort"})`);
  const tok = { token: r.body.token, expires_at: r.body.expires_at };
  writeJson(TOKEN_FILE, tok);
  return tok.token;
}
async function heartbeatOnce(cfg, payload) {
  let tok = readJson(TOKEN_FILE, null)?.token;
  if (!tok) tok = await connect(cfg);
  let r = await call(cfg, "/heartbeat", payload, tok);
  if (r.status === 401) { tok = await connect(cfg); r = await call(cfg, "/heartbeat", payload, tok); }
  if (r.status !== 200) throw new Error(`Heartbeat fehlgeschlagen (${r.status}: ${r.body?.error || "keine Antwort"})`);
  if (r.body?.token) writeJson(TOKEN_FILE, { token: r.body.token, expires_at: r.body.expires_at });
  // Hinweise (Fertig / Wartet) als Logs nachschieben
  let lines = [];
  try { lines = fs.readFileSync(QUEUE_FILE, "utf8").split("\n").filter(Boolean); } catch { lines = []; }
  if (lines.length) {
    const sending = QUEUE_FILE + ".sending";
    try { fs.renameSync(QUEUE_FILE, sending); } catch { return r.body; }
    const logs = fs.readFileSync(sending, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean).slice(-100);
    const lr = await call(cfg, "/logs", { logs }, tok);
    if (lr.status === 200) fs.unlinkSync(sending);
    else { fs.appendFileSync(QUEUE_FILE, fs.readFileSync(sending, "utf8")); fs.unlinkSync(sending); }
  }
  return r.body;
}

// Hintergrund-Sender: bündelt viele Ereignisse kurz hintereinander zu einem Heartbeat
async function pushLoop() {
  const cfg = config();
  if (!cfg.key) return;
  try { fs.mkdirSync(LOCK_DIR); } catch {
    try { if (now() - fs.statSync(LOCK_DIR).mtimeMs < 60_000) return; } catch { return; }
    // verwaistes Schloss übernehmen
  }
  try {
    for (let round = 0; round < 20; round++) {
      fs.utimesSync(LOCK_DIR, new Date(), new Date());
      await new Promise((r) => setTimeout(r, 1500));
      const dirtyAt = Number(readJson(DIRTY_FILE, 0)) || 0;
      const startedAt = now();
      try { await heartbeatOnce(cfg, buildStatus(allSessions())); writeJson(path.join(DIR, "last_ok.json"), { at: new Date().toISOString() }); }
      catch (e) { writeJson(path.join(DIR, "last_error.json"), { at: new Date().toISOString(), error: String(e?.message || e) }); }
      const again = Number(readJson(DIRTY_FILE, 0)) || 0;
      if (again <= Math.max(dirtyAt, startedAt - 1500)) break;
    }
  } finally { try { fs.rmdirSync(LOCK_DIR); } catch { /* egal */ } }
}
function triggerPush() {
  try {
    writeJson(DIRTY_FILE, now());
    const child = spawn(process.execPath, [SCRIPT, "push"], { detached: true, stdio: "ignore", windowsHide: true });
    child.unref();
  } catch { /* Anzeige ist nie wichtiger als Claude Code */ }
}

// ---------------- Statuszeile ----------------
function statusLine(s, j) {
  const parts = [];
  if (j.model?.display_name) parts.push(j.model.display_name);
  if (s?.rate?.five_hour) parts.push(`5h ${s.rate.five_hour.pct}%`);
  if (s?.rate?.seven_day) parts.push(`7T ${s.rate.seven_day.pct}%`);
  if (s?.context_pct != null) parts.push(`Ctx ${s.context_pct}%`);
  if (s?.todos?.total) parts.push(`✓ ${s.todos.done}/${s.todos.total}`);
  const err = readJson(path.join(DIR, "last_error.json"), null);
  const ok = readJson(path.join(DIR, "last_ok.json"), null);
  if (err && (!ok || Date.parse(err.at) > Date.parse(ok.at))) parts.push("Nexus ⚠");
  return parts.join(" · ");
}

// ---------------- Einrichtung ----------------
const SETTINGS = path.join(CLAUDE_DIR, "settings.json");
const HOOK_EVENTS = ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse", "Notification", "Stop", "SessionEnd"];
const quoteArg = (p) => `"${p.replace(/"/g, '\\"')}"`;
const myCmd = (mode) => `${quoteArg(process.execPath)} ${quoteArg(SCRIPT)} ${mode}`;
const isMine = (c) => typeof c === "string" && c.includes("nexus-claude-status");

function install(key) {
  if (!/^nxk_[0-9a-f]{48}$/.test(key || "")) throw new Error("Bitte den Verbindungsschlüssel nxk_… der App „Claude Code“ aus der Nexus App-Zentrale angeben.");
  mkdirp(SESS);
  const cfg = { ...config(), key };
  const st = readJson(SETTINGS, {}) || {};
  if (fs.existsSync(SETTINGS)) fs.copyFileSync(SETTINGS, `${SETTINGS}.vor-nexus-status.bak`);
  // vorhandene eigene Statuszeile behalten: wir rufen sie auf und zeigen ihre Ausgabe
  if (st.statusLine?.command && !isMine(st.statusLine.command)) cfg.previousStatusLine = st.statusLine.command;
  st.statusLine = { type: "command", command: myCmd("statusline"), refreshInterval: 60 };
  st.hooks ||= {};
  for (const ev of HOOK_EVENTS) {
    const list = (st.hooks[ev] || []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((hk) => !isMine(hk.command)) })).filter((g) => g.hooks.length);
    const entry = { hooks: [{ type: "command", command: myCmd("hook"), timeout: 10 }] };
    if (ev === "PreToolUse" || ev === "PostToolUse") entry.matcher = "*";
    st.hooks[ev] = [...list, entry];
  }
  writeJson(CFG_FILE, cfg);
  mkdirp(CLAUDE_DIR);
  fs.writeFileSync(SETTINGS, JSON.stringify(st, null, 2));
  console.log(`Eingerichtet.\n  Schlüssel: ${CFG_FILE}\n  Claude Code: ${SETTINGS} (Sicherung: settings.json.vor-nexus-status.bak)\nNeue Claude-Code-Sitzungen melden sich jetzt in Nexus. Prüfen: node "${SCRIPT}" test`);
}
function uninstall() {
  const st = readJson(SETTINGS, null);
  if (!st) { console.log("Keine settings.json gefunden."); return; }
  const cfg = config();
  if (isMine(st.statusLine?.command)) {
    if (cfg.previousStatusLine) st.statusLine = { type: "command", command: cfg.previousStatusLine };
    else delete st.statusLine;
  }
  for (const ev of Object.keys(st.hooks || {})) {
    st.hooks[ev] = st.hooks[ev].map((g) => ({ ...g, hooks: (g.hooks || []).filter((hk) => !isMine(hk.command)) })).filter((g) => g.hooks.length);
    if (!st.hooks[ev].length) delete st.hooks[ev];
  }
  fs.writeFileSync(SETTINGS, JSON.stringify(st, null, 2));
  console.log("Aus Claude Code entfernt. Schlüssel und Zustand liegen noch in " + DIR + " (Ordner kann gelöscht werden).");
}
async function test() {
  const cfg = config();
  if (!cfg.key) throw new Error("Noch nicht eingerichtet: node nexus-claude-status.mjs install nxk_…");
  try { fs.unlinkSync(TOKEN_FILE); } catch { /* egal */ }
  const st = buildStatus(allSessions());
  await heartbeatOnce(cfg, st);
  console.log(`Verbunden. Nexus zeigt jetzt: ${st.status_text}`);
}

// ---------------- Einstieg ----------------
async function main() {
  const [mode, arg] = process.argv.slice(2);
  if (mode === "hook") {
    try { const ev = JSON.parse((await stdin()) || "{}"); if (applyHook(ev, config())) triggerPush(); } catch { /* nie Claude Code stören */ }
    return;
  }
  if (mode === "statusline") {
    const raw = await stdin();
    let j = {};
    try { j = JSON.parse(raw || "{}"); } catch { j = {}; }
    let s = null;
    try { s = applyStatusline(j); if (s) triggerPush(); } catch { /* egal */ }
    const prev = config().previousStatusLine;
    if (prev) {
      try { process.stdout.write(execSync(prev, { input: raw, timeout: 3000, encoding: "utf8", windowsHide: true })); return; } catch { /* eigene Zeile zeigen */ }
    }
    process.stdout.write(statusLine(s, j));
    return;
  }
  if (mode === "push") return pushLoop();
  if (mode === "install") return install(arg);
  if (mode === "uninstall") return uninstall();
  if (mode === "test") return test();
  console.log("Verwendung: node nexus-claude-status.mjs install nxk_… | test | uninstall");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === SCRIPT;
if (isMain) main().catch((e) => { console.error(String(e?.message || e)); process.exitCode = 1; });
