// Nachttisch-Tablet (Idee aus jrns Zeichnung): Daueranzeige gedimmt + 4 Ansichten zum Wischen
// (Wecker/Timer, Claude, Nexus, Streaming) und ein KI-Assistent ohne Mikrofon.
// Läuft im Browser des Tablets (Silk oder Fully Kiosk). Anmeldung: dieselbe wie Nexus auf diesem Gerät.
// Claude-Daten: Display-Schlüssel (nur lesen) aus claude-display/, gespeichert unter nx_display_key.

// ---------- Mikrofon und Kamera auf dieser Seite sperren (vor allen Imports) ----------
try {
  window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => Promise.reject(new Error("Mikrofon und Kamera sind auf dem Tablet gesperrt."));
} catch { /* egal */ }

const { sb, rpc, q } = await import("./lib/api.js");
const { CONFIG } = await import("./config.js");

const $ = (id) => document.getElementById(id);
const LS = {
  get(k, d) { try { const v = localStorage.getItem("tb:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("tb:" + k, JSON.stringify(v)); } catch { /* privat */ } },
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const pad = (n) => String(n).padStart(2, "0");
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const ago = (iso) => { if (!iso) return ""; const s = Math.max(0, (Date.now() - new Date(iso)) / 1000); return s < 60 ? "gerade eben" : s < 3600 ? `vor ${Math.round(s / 60)} min` : s < 86400 ? `vor ${Math.round(s / 3600)} h` : `vor ${Math.round(s / 86400)} T`; };
const DAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

// Fully Kiosk Browser hat eine JS-Schnittstelle: echte Helligkeit und Bildschirm an/aus
const fully = window.fully;
const settings = Object.assign({ dimAfter: 90, brightDay: 180, brightDim: 5, streams: null }, LS.get("settings", {}));

// ---------- Ansichten wischen ----------
const pager = $("pager");
const pages = [...pager.querySelectorAll(".page")];
let cur = Math.min(LS.get("page", 0), pages.length - 1);
$("dots").innerHTML = pages.map((p, i) => `<button aria-label="${esc(p.dataset.name)}" data-i="${i}"></button>`).join("");
$("dots").addEventListener("click", (e) => { const i = e.target.dataset?.i; if (i !== undefined) go(+i); });
function go(i) {
  cur = (i + pages.length) % pages.length;
  pager.style.transform = `translateX(${-cur * 100}vw)`;
  [...$("dots").children].forEach((b, j) => b.classList.toggle("on", j === cur));
  LS.set("page", cur);
}
let sx = null, sy = null;
pager.addEventListener("touchstart", (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
pager.addEventListener("touchend", (e) => {
  if (sx === null) return;
  const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(cur + (dx < 0 ? 1 : -1));
});
document.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") go(cur + 1); if (e.key === "ArrowLeft") go(cur - 1); });
go(cur);

// ---------- Daueranzeige: nach X s ohne Berührung gedimmt, Tippen weckt ----------
let idleT = null;
const aod = $("aod");
function bright(v) { try { if (fully?.setScreenBrightness) fully.setScreenBrightness(v); } catch { /* kein Fully */ } }
function dim() { document.body.classList.add("dimmed"); bright(settings.brightDim); refreshAod(); }
function wake() {
  document.body.classList.remove("dimmed"); bright(settings.brightDay);
  clearTimeout(idleT); idleT = setTimeout(dim, settings.dimAfter * 1000);
}
aod.addEventListener("click", (e) => { e.stopPropagation(); wake(); });
["touchstart", "mousedown", "keydown"].forEach((ev) => document.addEventListener(ev, () => { if (!document.body.classList.contains("dimmed")) wake(); }, { passive: true }));
$("btnDim").onclick = (e) => { e.stopPropagation(); dim(); };
try { if (fully?.setBooleanSetting) fully.setBooleanSetting("keepScreenOn", true); } catch { /* egal */ }

// ---------- Uhr ----------
function tickClock() {
  const d = new Date();
  const date = d.toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
  $("clockBig").textContent = hm(d); $("aodTime").textContent = hm(d);
  $("clockDate").textContent = date; $("aodDate").textContent = date;
  checkAlarms(d); tickTimer();
}

// ---------- Wecker ----------
let alarms = LS.get("alarms", []);            // { id, time:"07:00", days:[1..5] | [], on:true }
let snoozeUntil = null, lastFired = LS.get("lastFired", "");
let newDays = [1, 2, 3, 4, 5];
$("alarmDays").innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<button class="chip" data-d="${d}">${DAYS[d]}</button>`).join("");
const drawDays = () => [...$("alarmDays").children].forEach((b) => b.classList.toggle("on", newDays.includes(+b.dataset.d)));
$("alarmDays").onclick = (e) => { const d = e.target.dataset?.d; if (d === undefined) return; newDays = newDays.includes(+d) ? newDays.filter((x) => x !== +d) : [...newDays, +d]; drawDays(); };
drawDays();
$("alarmAdd").onclick = () => { const t = $("alarmTime").value; if (!/^\d\d:\d\d$/.test(t)) return; alarms.push({ id: Date.now(), time: t, days: [...newDays], on: true }); saveAlarms(); };
function saveAlarms() { LS.set("alarms", alarms); drawAlarms(); }
function nextAlarm() {
  const now = new Date(); let best = null;
  for (const a of alarms.filter((x) => x.on)) for (let k = 0; k < 8; k++) {
    const d = new Date(now); d.setDate(d.getDate() + k); const [H, M] = a.time.split(":").map(Number); d.setHours(H, M, 0, 0);
    if (d <= now || (a.days.length && !a.days.includes(d.getDay()))) continue;
    if (!best || d < best.d) best = { d, a }; break;
  }
  return best;
}
function drawAlarms() {
  $("alarmList").innerHTML = alarms.length ? alarms.map((a) => `<div class="tb-item"><b>${esc(a.time)}</b><span class="faint grow">${a.days.length ? a.days.map((d) => DAYS[d]).join(" ") : "einmal"}</span>
    <button class="btn sm ${a.on ? "primary" : ""}" data-t="${a.id}">${a.on ? "an" : "aus"}</button><button class="btn sm" data-x="${a.id}" aria-label="Löschen">✕</button></div>`).join("") : `<div class="faint">Kein Wecker gestellt.</div>`;
  const n = nextAlarm();
  $("aodAlarm").textContent = n ? `⏰ ${hm(n.d)} ${n.d.toDateString() === new Date().toDateString() ? "heute" : DAYS[n.d.getDay()]}` : "";
}
$("alarmList").onclick = (e) => {
  const t = e.target.dataset?.t, x = e.target.dataset?.x;
  if (t) { const a = alarms.find((y) => String(y.id) === t); a.on = !a.on; saveAlarms(); }
  if (x) { alarms = alarms.filter((y) => String(y.id) !== x); saveAlarms(); }
};
function checkAlarms(d) {
  const key = `${d.toDateString()} ${hm(d)}`;
  if (snoozeUntil && d >= snoozeUntil) { snoozeUntil = null; ring("Wecker (Schlummern vorbei)"); }
  if (lastFired === key) return;
  for (const a of alarms) if (a.on && a.time === hm(d) && (!a.days.length || a.days.includes(d.getDay()))) {
    lastFired = key; LS.set("lastFired", key);
    if (!a.days.length) { a.on = false; saveAlarms(); }
    ring(`Wecker ${a.time}`);
  }
}

// Ton ohne Audiodatei (WebAudio). Browser erlauben Ton erst nach einer ersten Berührung → Hinweis in der Anleitung.
let actx = null, beepT = null;
function beepLoop() {
  try { actx ??= new (window.AudioContext || window.webkitAudioContext)(); actx.resume?.(); } catch { return; }
  let n = 0;
  const one = () => {
    const o = actx.createOscillator(), g = actx.createGain(); o.frequency.value = n % 2 ? 660 : 880; o.type = "sine";
    const vol = Math.min(0.6, 0.08 + n * 0.02);          // wird langsam lauter
    g.gain.setValueAtTime(vol, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + 0.35);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.4); n++;
  };
  one(); beepT = setInterval(one, 700);
}
document.addEventListener("touchstart", () => { try { actx ??= new (window.AudioContext || window.webkitAudioContext)(); actx.resume?.(); } catch { /* egal */ } }, { once: true, passive: true });
function ring(text) {
  $("ringText").textContent = text; $("ring").classList.remove("hidden");
  wake(); clearInterval(beepT); beepLoop();
  try { fully?.turnScreenOn?.(); } catch { /* egal */ }
}
function stopRing() { clearInterval(beepT); $("ring").classList.add("hidden"); drawAlarms(); }
$("ringStop").onclick = stopRing;
$("ringSnooze").onclick = () => { snoozeUntil = new Date(Date.now() + 9 * 60000); stopRing(); };

// ---------- Timer ----------
let timerEnd = LS.get("timerEnd", null);
$("timerPresets").innerHTML = [1, 3, 5, 10, 15, 25, 30, 60].map((m) => `<button class="chip" data-m="${m}">${m} min</button>`).join("");
$("timerPresets").onclick = (e) => { const m = e.target.dataset?.m; if (m) startTimer(+m); };
$("timerStart").onclick = () => startTimer(+$("timerMin").value || 10);
$("timerStop").onclick = () => { timerEnd = null; LS.set("timerEnd", null); tickTimer(); };
function startTimer(min) { timerEnd = Date.now() + min * 60000; LS.set("timerEnd", timerEnd); tickTimer(); }
function tickTimer() {
  if (!timerEnd) { $("timerShow").textContent = "00:00"; return; }
  const s = Math.max(0, Math.round((timerEnd - Date.now()) / 1000));
  $("timerShow").textContent = s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
  if (s === 0) { timerEnd = null; LS.set("timerEnd", null); ring("Timer abgelaufen"); }
}

// ---------- Claude (Display-Schlüssel, nur lesen) ----------
const CLAUDE_API = `${CONFIG.supabaseUrl}/functions/v1/nx-apps/status?logs=6`;
let claude = null;
const DEMO = location.hash === "#demo";   // Vorschau ohne Anmeldung und Schlüssel
async function loadClaude() {
  if (DEMO) {
    const iso = (m) => new Date(Date.now() + m * 60000).toISOString();
    claude = { status: "online", last_seen: iso(-0.2), metrics: { state: "arbeitet", project: "creator-suite", model: "Opus", task: "Statusanzeige bauen und testen", tool: "Bash: npm test", progress: 57, todo_done: 4, todo_total: 7, todo_current: "Web-Anzeige bauen", quota_5h: 34, quota_7d: 18 },
      processes: [{ project: "creator-suite", status: "arbeitet", task: "Statusanzeige bauen", progress: 57 }, { project: "jopml-nexus", status: "wartet", waiting_for: "Freigabe für Bash nötig", progress: 80 }],
      logs: [{ at: iso(-2), message: "jopml-nexus: Freigabe für Bash nötig" }, { at: iso(-25), message: "homelab-kit fertig nach 18 min" }] };
    return drawClaude();
  }
  const key = localStorage.getItem("nx_display_key");
  if (!key) { claude = { missing: true }; return drawClaude(); }
  try {
    const r = await fetch(CLAUDE_API, { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    claude = r.ok ? j : { error: j.error || `Fehler ${r.status}` };
  } catch { claude = { error: "Keine Verbindung" }; }
  drawClaude();
}
function drawClaude() {
  const b = $("claudeBody");
  if (!claude) return;
  if (claude.missing) {
    b.innerHTML = `<div class="tb-card"><p>Für diese Ansicht braucht das Tablet den <b>Display-Schlüssel</b> (nur lesen).</p>
      <p class="faint">Nexus › Apps › Claude Code › Schlüssel › Display-Schlüssel erzeugen, dann hier einfügen:</p>
      <div class="tb-row"><input id="dkey" class="input" placeholder="nxk_…" autocomplete="off"><button class="btn primary" id="dkeySave">Speichern</button></div></div>`;
    $("dkeySave").onclick = () => { const v = $("dkey").value.trim(); if (/^nxk_/.test(v)) { localStorage.setItem("nx_display_key", v); loadClaude(); } };
    $("aodClaude").textContent = "nicht verbunden"; return;
  }
  if (claude.error) { b.innerHTML = `<div class="tb-card bad">${esc(claude.error)}</div>`; $("aodClaude").textContent = "Fehler"; return; }
  const m = claude.metrics || {};
  const st = claude.status === "offline" ? "offline" : (m.state || "bereit");
  const q5 = typeof m.quota_5h === "number" ? m.quota_5h : null, q7 = typeof m.quota_7d === "number" ? m.quota_7d : null;
  const bar = (p) => `<div class="tb-bar-p"><i style="width:${Math.max(0, Math.min(100, p || 0))}%"></i></div>`;
  $("claudeAgo").textContent = claude.last_seen ? ago(claude.last_seen) : "";
  b.innerHTML = `
    <div class="tb-card"><div class="tb-k">Status</div><div class="tb-state s-${esc(st)}">${esc(st)}</div>
      <div>${esc(m.project || "")}${m.model ? ` · ${esc(m.model)}` : ""}</div><div class="faint">${esc(m.task || "")}</div><div class="faint mono">${esc(m.tool || "")}</div>
      ${typeof m.progress === "number" ? `<div class="tb-k" style="margin-top:12px">Fortschritt ${m.progress} %${m.todo_total ? ` · ${m.todo_done}/${m.todo_total} Schritte` : ""}</div>${bar(m.progress)}<div class="faint">${esc(m.todo_current || "")}</div>` : ""}</div>
    <div class="tb-card"><div class="tb-k">Kontingent</div>
      ${q5 === null ? `<div class="faint">Noch keine Werte (nur Pro/Max, nach der ersten Antwort)</div>` : `<div class="tb-big">${q5} %</div><div class="faint">genutzt (5 h)</div>${bar(q5)}`}
      ${q7 === null ? "" : `<div class="faint" style="margin-top:8px">7 Tage: ${q7} %</div>${bar(q7)}`}</div>
    <div class="tb-card wide"><div class="tb-k">Laufende Prozesse</div>${(claude.processes || []).map((p) => `<div class="tb-item"><b>${esc(p.project || p.name)}</b><span class="tb-state s-${esc(p.status)}">${esc(p.status)}</span><span class="faint grow">${esc(p.waiting_for || p.task || "")}</span><span>${typeof p.progress === "number" ? p.progress + " %" : ""}</span></div>`).join("") || `<div class="faint">Keine</div>`}</div>
    <div class="tb-card wide"><div class="tb-k">Hinweise</div>${(claude.logs || []).map((l) => `<div class="tb-item"><span class="faint">${esc(hm(new Date(l.at)))}</span><span class="grow">${esc(l.message)}</span></div>`).join("") || `<div class="faint">Keine</div>`}</div>`;
  $("aodClaude").textContent = st === "offline" ? "offline" : `${st}${q5 !== null ? ` · ${q5} %` : ""}`;
}

// ---------- Nexus (eigene Anmeldung, wie Nexus auf diesem Gerät) ----------
let session = null;
async function loadNexus() {
  const b = $("nexusBody");
  if (DEMO) return drawNexus({ projects_active: 6, projects_total: 11, servers_online: 3, servers_total: 4, servers_problem: 1, events_upcoming: 2, next_event: { name: "Projekt Sommerfest", date: new Date(Date.now() + 5 * 864e5).toISOString(), tasks_done: 17, tasks_total: 25 },
    ai_tokens_today: 48200, ai_requests_today: 37, notifications_unread: 2, jopml: { online_now: 4, users: 58, tickets_open: 1 }, open_tasks: [{ title: "Getränke bestellen", event: "Sommerfest" }, { title: "Flyer drucken", event: "Sommerfest" }] },
    [{ title: "Server JARON-DESKTOP2 wieder online", created_at: new Date(Date.now() - 6e5).toISOString() }, { title: "Neues Ticket in JOPML", created_at: new Date(Date.now() - 36e5).toISOString(), read: true }], 0);
  if (!session) {
    b.innerHTML = `<div class="tb-card"><p>Melde dich auf diesem Tablet einmal in Nexus an, dann erscheint hier die Übersicht.</p><a class="btn primary" href="./">Nexus öffnen und anmelden</a></div>`;
    $("aodNexus").textContent = "nicht angemeldet"; $("aodNotes").textContent = "–"; return;
  }
  try {
    const [o, notes, errs] = await Promise.all([
      rpc("cc_overview"),
      q(sb.from("cc_notifications").select("id,title,body,level,created_at,read").order("created_at", { ascending: false }).limit(6)).catch(() => []),
      q(sb.from("nx_errors").select("id", { count: "exact", head: true }).gte("created_at", new Date(Date.now() - 86400e3).toISOString())).catch(() => null),
    ]);
    drawNexus(o, notes, errs && typeof errs.count === "number" ? errs.count : (o.jopml?.errors_24h ?? 0));
  } catch (e) { b.innerHTML = `<div class="tb-card bad">Nexus nicht erreichbar: ${esc(e.message)}</div>`; $("aodNexus").textContent = "nicht erreichbar"; }
}
function drawNexus(o, notes, errN) {
  const b = $("nexusBody");
  const ev = o.next_event;
    const tile = (k, v, s = "") => `<div class="tb-card"><div class="tb-k">${esc(k)}</div><div class="tb-big">${esc(v)}</div><div class="faint">${esc(s)}</div></div>`;
    b.innerHTML = `<div class="tb-tiles">
        ${tile("Projekte", o.projects_active, `${o.projects_total} gesamt`)}
        ${tile("Geräte online", `${o.servers_online}/${o.servers_total}`, o.servers_problem ? `${o.servers_problem} mit Problem` : "alles gut")}
        ${tile("Events", o.events_upcoming, ev ? `nächstes: ${ev.name}` : "keins geplant")}
        ${tile("Fehler 24 h", errN, o.jopml?.tickets_open ? `${o.jopml.tickets_open} Tickets offen` : "")}
        ${tile("KI heute", Intl.NumberFormat("de-DE", { notation: "compact" }).format(o.ai_tokens_today || 0), `${o.ai_requests_today || 0} Anfragen`)}
        ${tile("JOPML online", o.jopml?.online_now ?? "–", `${o.jopml?.users ?? "–"} Nutzer`)}
      </div>
      ${ev ? `<div class="tb-card wide"><div class="tb-k">Nächstes Event</div><b>${esc(ev.name)}</b> · ${esc(new Date(ev.date).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "short" }))}${ev.tasks_total ? ` · ${ev.tasks_done}/${ev.tasks_total} Aufgaben` : ""}</div>` : ""}
      <div class="tb-card wide"><div class="tb-k">Offene Aufgaben</div>${(o.open_tasks || []).map((t) => `<div class="tb-item"><span>${esc(t.title)}</span><span class="faint grow">${esc(t.event || "")}</span></div>`).join("") || `<div class="faint">Keine</div>`}</div>
      <div class="tb-card wide"><div class="tb-k">Benachrichtigungen</div>${notes.map((n) => `<div class="tb-item ${n.read ? "" : "unread"}"><span class="faint">${esc(ago(n.created_at))}</span><span class="grow">${esc(n.title)}</span></div>`).join("") || `<div class="faint">Keine</div>`}</div>`;
    $("nexusAgo").textContent = `aktualisiert ${hm(new Date())}`;
    $("aodNexus").textContent = `${o.servers_online}/${o.servers_total} online${errN ? ` · ${errN} Fehler` : ""}`;
    $("aodNotes").textContent = o.notifications_unread ? `${o.notifications_unread} neu` : "keine neuen";
}

// ---------- Streaming ----------
const STREAMS = settings.streams || [
  ["YouTube", "https://www.youtube.com/", "#ff0033"], ["Prime Video", "https://www.primevideo.com/", "#1a98ff"],
  ["Netflix", "https://www.netflix.com/", "#e50914"], ["Disney+", "https://www.disneyplus.com/", "#113ccf"], ["Twitch", "https://www.twitch.tv/", "#9146ff"],
];
$("streams").innerHTML = STREAMS.map(([n, u, c]) => `<a class="stream" href="${esc(u)}" target="_blank" rel="noopener" style="--c:${esc(c)}">${esc(n)}</a>`).join("");

// ---------- KI-Assistent (ohne Mikrofon) ----------
$("btnAi").onclick = async (e) => {
  e.stopPropagation();
  if (!session) { location.href = "./"; return; }
  const { openAiDrawer } = await import("./lib/assistant.js");
  openAiDrawer({ admin: true, storeKey: "chat:tablet" });
};

// ---------- Einstellungen ----------
$("btnSet").onclick = (e) => {
  e.stopPropagation();
  const v = window.prompt(`Dimmen nach wie vielen Sekunden? (jetzt ${settings.dimAfter})`, String(settings.dimAfter));
  if (v && +v >= 10) { settings.dimAfter = +v; LS.set("settings", settings); wake(); }
};

function refreshAod() { drawAlarms(); }

// ---------- Start ----------
({ data: { session } } = await sb.auth.getSession());
sb.auth.onAuthStateChange((_e, s) => { session = s; });
tickClock(); setInterval(tickClock, 1000);
drawAlarms(); wake();
loadClaude(); setInterval(loadClaude, 15_000);
loadNexus(); setInterval(loadNexus, 60_000);
