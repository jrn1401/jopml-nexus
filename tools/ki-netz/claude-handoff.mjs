#!/usr/bin/env node
// JOPML Nexus – automatische Übergabe aus Claude Code (Arbeitsprotokoll).
//
// Läuft auf dem Rechner mit Claude Code (Node 18+, keine Pakete). Claude Code ruft das Skript als Hook auf
// (Stop, PreCompact, SessionEnd). Es trägt den Stand automatisch in Nexus ein: Projekt, Aufgabe (letzter
// Prompt), Branch, Repository, geänderte Dateien, letzte Commits, nächster Schritt (Ende der letzten Antwort).
// Pro Repository und Branch gibt es EINEN Eintrag, der fortgeschrieben wird. Ist das Claude-Kontingent fast
// aufgebraucht (Statuszeile ≥ 90 %) oder meldet Claude ein Limit, wird der Eintrag als „Claude-Limit“ markiert –
// dann macht die Creator Suite (Weiterprogrammieren) oder eine andere KI genau dort weiter.
//
// Befehle:
//   node claude-handoff.mjs install [--statusline]   Hooks in ~/.claude/settings.json eintragen
//   node claude-handoff.mjs uninstall                 Hooks wieder entfernen
//   node claude-handoff.mjs hook                      (von Claude Code aufgerufen)
//   node claude-handoff.mjs statusline                (optional als Statuszeile: merkt sich das Kontingent)
//   node claude-handoff.mjs now ["Grund"]             sofort eine Übergabe für das aktuelle Verzeichnis schreiben
//
// Schlüssel: NEXUS_AGENT_KEY (nxg_…, Nexus › KI-Netz · Creator Suite › Agenten-Schlüssel) als Umgebungsvariable
// oder einmalig in ~/.claude/nexus-handoff/config.json als {"key":"nxg_…"} (liegt nur auf diesem Rechner, nie im Repo).
// Datenschutz: gesendet werden nur Prompt-Anfang, Ende der letzten Antwort, Dateinamen und Commit-Titel –
// keine Dateiinhalte. Abschaltbar mit {"sendText": false} in config.json.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(import.meta.url);
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
const DIR = path.join(CLAUDE_DIR, "nexus-handoff");
const CFG_FILE = path.join(DIR, "config.json");
const STATE_FILE = path.join(DIR, "state.json");
const RATE_FILE = path.join(DIR, "rate.json");
const STATUS_SESS = path.join(CLAUDE_DIR, "nexus-status", "sessions");
const SETTINGS = path.join(CLAUDE_DIR, "settings.json");
const URL_ = process.env.NEXUS_URL || "https://qeomooxbfpwvcprvmows.supabase.co";
const ANON = process.env.NEXUS_PUBLIC_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6" +
  "ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE";
const THROTTLE_MS = 2 * 60_000;
const LIMIT_PCT = 90;
const HOOK_EVENTS = ["Stop", "PreCompact", "SessionEnd"];

const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
function writeJson(f, o) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(o, null, 2));
  fs.renameSync(tmp, f);
}
export const short = (s, n) => {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+/g, " ").trim();
  return t ? (t.length > n ? `${t.slice(0, n - 1)}…` : t) : null;
};
const config = () => ({ sendText: true, from: "claude-code", ...(readJson(CFG_FILE, {}) || {}) });
const agentKey = () => {
  const k = (process.env.NEXUS_AGENT_KEY || config().key || "").trim();
  return /^nxg_[0-9a-f]{48}$/.test(k) ? k : null;
};

// ---------------- Git (feste Argumente) ----------------
function git(cwd, args) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
  } catch { return null; }
}
export function parseRemote(url) {
  const m = /github\.com[:/]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(String(url || "").trim());
  return m ? `${m[1]}/${m[2]}` : null;
}
export function repoInfo(cwd) {
  const root = git(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) return null;
  const branch = git(root, ["rev-parse", "--abbrev-ref", "HEAD"]) || "";
  const repo = parseRemote(git(root, ["remote", "get-url", "origin"]));
  const files = (git(root, ["status", "--porcelain=v1", "--untracked-files=normal"]) || "")
    .split("\n").filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, ""))
    .filter((f) => !/(^|\/)(\.env($|\.)|.*\.(pem|key)$)/i.test(f) || /\.env\.example$/.test(f)).slice(0, 50);
  const commits = (git(root, ["log", "-5", "--pretty=%h %s"]) || "").split("\n").filter(Boolean);
  return { root, project: path.basename(root), branch, repo, files, commits };
}

// ---------------- Transcript: letzter Prompt, letzte Antwort, Limit-Meldung ----------------
const textOf = (content) => typeof content === "string" ? content
  : Array.isArray(content) ? content.filter((c) => c?.type === "text").map((c) => c.text).join("\n") : "";
export function readTranscript(file, maxBytes = 2_000_000) {
  const out = { prompt: null, answer: null, limit: false };
  if (!file) return out;
  let text = "";
  try {
    const fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    text = buf.toString("utf8");
  } catch { return out; }
  for (const line of text.split("\n")) {
    let j; try { j = JSON.parse(line); } catch { continue; }
    const msg = j.message || {};
    const role = msg.role || j.type;
    const t = textOf(msg.content);
    if (role === "user" && t && !t.startsWith("<") && !j.isMeta) out.prompt = t;
    if (role === "assistant" && t) out.answer = t;
    if (/usage limit|rate limit|limit reached|Limit erreicht|5-hour limit|weekly limit/i.test(t) && (role === "assistant" || j.isApiErrorMessage)) out.limit = true;
  }
  return out;
}

// ---------------- Kontingent (eigene Statuszeile oder nexus-claude-status) ----------------
export function ratePct(sessionId, t = Date.now()) {
  const fresh = (w) => (w && (!w.resets_at || w.resets_at * 1000 > t) ? w.pct ?? null : null);
  const pick = (r) => (r ? Math.max(fresh(r.five_hour) ?? 0, fresh(r.seven_day) ?? 0) : 0);
  const own = readJson(RATE_FILE, null);
  const other = sessionId ? readJson(path.join(STATUS_SESS, `${String(sessionId).replace(/[^\w.-]/g, "_")}.json`), null)?.rate : null;
  return Math.max(pick(own), pick(other));
}

// ---------------- Nexus ----------------
async function rpc(fn, args) {
  const key = agentKey();
  if (!key) throw new Error("NEXUS_AGENT_KEY fehlt (nxg_…)");
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key: key, ...args }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.message || `HTTP ${res.status}`);
  return body;
}

/** Baut den Übergabe-Inhalt aus Repo-Stand und Transcript (rein, testbar). */
export function buildHandoff(info, tr, { reason, sendText = true } = {}) {
  const p = {
    project: short(info.project, 120) || "Projekt",
    task: (sendText && short(tr.prompt, 500)) || `Arbeit an ${info.branch || info.project}`,
    done: info.commits.length ? `Letzte Commits:\n${info.commits.join("\n")}` : "Noch keine Commits auf diesem Branch.",
    next: (sendText && short(tr.answer?.split("\n").slice(-12).join(" "), 900)) || "Stand im Repository prüfen und beim offenen Punkt weitermachen.",
    files: info.files,
    branch: info.branch || "",
  };
  if (info.repo) p.repo = info.repo;
  if (reason) p.reason = reason;
  return p;
}

export async function writeHandoff({ cwd, transcript, sessionId, event, force = false, reason: forced = null }) {
  const info = repoInfo(cwd);
  if (!info) return { skipped: "kein Git-Repository" };
  const tr = readTranscript(transcript);
  const pct = ratePct(sessionId);
  const limit = tr.limit || pct >= LIMIT_PCT;
  const reason = forced || (limit ? `Claude-Limit${pct ? ` (${pct} %)` : ""}` : event ? `Claude Code: ${event}` : null);
  const state = readJson(STATE_FILE, {}) || {};
  const slot = `${info.repo || info.root}#${info.branch}`;
  const prev = state[slot];
  // Drosseln: normale Ereignisse höchstens alle 2 Min.; ein Limit nur einmal, bis es wieder normal läuft.
  if (!force && prev && Date.now() - prev.at < THROTTLE_MS && (!limit || prev.limit)) return { skipped: "gedrosselt" };
  const p = buildHandoff(info, tr, { reason, sendText: config().sendText });
  let id = prev?.id || null;
  try {
    id = await rpc("nx_ai_agent_handoff_save", { p: id ? { ...p, project: undefined, task: undefined, status: "offen" } : p, p_id: id, p_from: config().from });
  } catch (e) {
    if (!id || !/nicht gefunden/.test(String(e.message))) throw e;
    id = await rpc("nx_ai_agent_handoff_save", { p, p_id: null, p_from: config().from });
  }
  state[slot] = { id, at: Date.now(), limit };
  writeJson(STATE_FILE, state);
  return { id, limit };
}

async function stdinJson() {
  let s = "";
  for await (const c of process.stdin) s += c;
  try { return JSON.parse(s || "{}"); } catch { return {}; }
}

// ---------------- Einrichten ----------------
export function addHooks(st, cmd, { statusline = false } = {}) {
  st.hooks = st.hooks || {};
  for (const ev of HOOK_EVENTS) {
    const list = (st.hooks[ev] = st.hooks[ev] || []);
    if (!list.some((g) => (g.hooks || []).some((h) => h.command === cmd)))
      list.push({ hooks: [{ type: "command", command: cmd, timeout: 20 }] });
  }
  if (statusline && !st.statusLine) st.statusLine = { type: "command", command: cmd.replace(/ hook$/, " statusline") };
  return st;
}
export function removeHooks(st, script) {
  for (const ev of Object.keys(st.hooks || {})) {
    st.hooks[ev] = st.hooks[ev]
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !String(h.command).includes(script)) }))
      .filter((g) => g.hooks.length);
    if (!st.hooks[ev].length) delete st.hooks[ev];
  }
  if (String(st.statusLine?.command || "").includes(script)) delete st.statusLine;
  return st;
}

async function main(argv) {
  const [cmd = "help", ...rest] = argv;
  const quoted = `node "${SCRIPT}" hook`;
  if (cmd === "install") {
    writeJson(SETTINGS, addHooks(readJson(SETTINGS, {}) || {}, quoted, { statusline: rest.includes("--statusline") }));
    console.log(`Hooks eingetragen in ${SETTINGS}.${agentKey() ? "" : "\nNoch fehlt der Schlüssel: NEXUS_AGENT_KEY setzen oder in " + CFG_FILE + " als {\"key\":\"nxg_…\"} speichern."}`);
  } else if (cmd === "uninstall") {
    writeJson(SETTINGS, removeHooks(readJson(SETTINGS, {}) || {}, path.basename(SCRIPT)));
    console.log("Hooks entfernt.");
  } else if (cmd === "hook") {
    const j = await stdinJson();
    // Ein Hook darf Claude Code nie blockieren: Fehler nur auf stderr, Exit 0.
    try {
      await writeHandoff({ cwd: j.cwd || process.cwd(), transcript: j.transcript_path, sessionId: j.session_id, event: j.hook_event_name });
    } catch (e) { process.stderr.write(`Nexus-Übergabe: ${e.message}\n`); }
  } else if (cmd === "statusline") {
    const j = await stdinJson();
    const rl = j.rate_limits;
    if (rl) {
      const w = (x) => (x ? { pct: Math.round(x.used_percentage), resets_at: x.resets_at } : null);
      writeJson(RATE_FILE, { five_hour: w(rl.five_hour), seven_day: w(rl.seven_day), at: Date.now() });
    }
    const pct = ratePct(j.session_id);
    if (pct >= LIMIT_PCT && j.workspace?.current_dir) {
      await writeHandoff({ cwd: j.workspace.current_dir, transcript: j.transcript_path, sessionId: j.session_id, event: "Statuszeile" }).catch(() => {});
    }
    const parts = [j.model?.display_name, rl?.five_hour ? `5h ${Math.round(rl.five_hour.used_percentage)}%` : null,
      rl?.seven_day ? `7T ${Math.round(rl.seven_day.used_percentage)}%` : null, pct >= LIMIT_PCT ? "→ Übergabe in Nexus" : null].filter(Boolean);
    process.stdout.write(parts.join(" · "));
  } else if (cmd === "now") {
    const r = await writeHandoff({ cwd: process.cwd(), force: true, reason: rest.join(" ") || "manuell" });
    console.log(r.id ? `Übergabe gespeichert: ${r.id}` : r.skipped);
  } else {
    console.log(fs.readFileSync(SCRIPT, "utf8").split("\n").filter((l) => l.startsWith("//")).map((l) => l.slice(3)).join("\n"));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) main(process.argv.slice(2));
