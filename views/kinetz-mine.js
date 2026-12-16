// „Mein KI-Netz“ für alle: beitreten (kostenlos) oder Zugangsschlüssel einlösen, eigene PCs ins Netz bringen
// (Token + Setup), Verbrauch und Limit. Plus Live-Tracker der Creator Engine (CPU, RAM, GPU, Watt).
// Daten nur über die RPCs nx_ai_my_* / nx_ai_join / nx_ai_redeem (nx_ai_public.sql) und RLS auf nx_app_metrics.
import { sb, q, rpc } from "../lib/api.js";
import { h, icon, fmtAgo, fmtNum, empty, stat, toast, toastErr, modal, confirmDialog, formModal, copyText } from "../lib/ui.js";
import { sparkline } from "../lib/charts.js";

const RAW = "https://jrn1401.github.io/jopml-nexus/tools/ki-netz";
const TIER = { basis: ["Basis · kostenlos", "b-idle"], freund: ["Freund · Rechenleistung frei", "b-ok"], abo: ["Abo", "b-pri"] };
const JOB = { queued: ["Wartet", "b-idle"], running: ["Läuft", "b-pri"], done: ["Fertig", "b-ok"], failed: ["Fehler", "b-bad"], cancelled: ["Abgebrochen", "b-idle"] };
const card = (headKids, ...body) => h("div.card", h("div.card-head", ...headKids), h("div.card-body", ...body));
const reload = () => window.dispatchEvent(new Event("hashchange"));
const KEY_RE = /^nxz_[0-9a-f]{48}$/;

// null = Migration nx_ai_public.sql fehlt noch (dann blendet die Seite den Bereich aus)
export async function loadMine() {
  try { return await rpc("nx_ai_my_overview"); }
  catch (e) { if (/does not exist|Could not find the function/.test(String(e.message || e))) return null; throw e; }
}

// Nicht Mitglied: beitreten oder Schlüssel einlösen
export function joinCard({ compact = false } = {}) {
  const inp = h("input.input", { placeholder: "nxz_…", autocomplete: "off", spellcheck: "false", "aria-label": "Zugangsschlüssel", style: { fontFamily: "monospace" } });
  const redeem = h("button.btn.primary", { onclick: async () => {
    const code = inp.value.trim().toLowerCase();
    if (!KEY_RE.test(code)) return toast("Der Schlüssel beginnt mit nxz_ und hat 52 Zeichen", "err");
    redeem.disabled = true;
    try { const r = await rpc("nx_ai_redeem", { p_code: code }); if (!r.ok) throw new Error(r.error); toast("Freigeschaltet"); reload(); }
    catch (e) { toastErr(e); redeem.disabled = false; }
  } }, "Einlösen");
  const join = h("button.btn", { onclick: async () => {
    join.disabled = true;
    try { await rpc("nx_ai_join"); toast("Willkommen im KI-Netz"); reload(); } catch (e) { toastErr(e); join.disabled = false; }
  } }, icon("plus"), "Kostenlos beitreten");
  return card([h("h3", icon("key"), compact ? "Zugang zur Creator Suite" : "Beim KI-Netz mitmachen")],
    h("p.muted", { style: { marginTop: 0 } }, "Creator Suite und KI-Netz gibt es nur mit Zugang. Entweder du löst einen Zugangsschlüssel von jrn ein (Rechenleistung kostenlos, 200 Anfragen am Tag) oder du trittst so bei (20 Anfragen am Tag, +100 für jeden eigenen PC im Netz)."),
    h("div.row", { style: { gap: "6px", flexWrap: "wrap" } }, h("div", { style: { flex: "1", minWidth: "240px" } }, inp), redeem),
    h("div.row", { style: { gap: "6px", marginTop: "10px", flexWrap: "wrap", alignItems: "center" } }, join,
      h("span.faint", { style: { fontSize: "12px" } }, "Du meldest dich mit deinem Google-Konto an, sonst wird nichts geteilt.")));
}

// Mitglied: Stufe, Limit, eigene PCs, letzte Anfragen
export function mineCard(o) {
  const me = o.me;
  if (!me.member && !me.admin) return joinCard();
  const [tt] = me.admin ? ["Admin", "b-acc"] : (TIER[me.tier] || [me.tier || "–", "b-idle"]);
  const share = h("input", { type: "checkbox", checked: !!me.community, onchange: (e) => rpc("nx_ai_set_community", { p_on: e.target.checked }).then(() => toast("Gespeichert"), toastErr) });
  return h("div.stack", { style: { gap: "16px" } },
    h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 180px), 1fr))" } },
      stat("Mein Zugang", tt, { ic: "key", sub: me.creator ? "Creator Suite freigeschaltet" : "Creator Suite gesperrt" }),
      me.member ? stat("Anfragen heute", `${fmtNum(me.used_today)} / ${fmtNum(me.daily_limit)}`, { ic: "activity", sub: o.workers.length ? "inkl. Bonus für deine PCs" : "+100 je eigenem PC" }) : null,
      stat("Meine PCs", `${o.workers.filter((w) => w.online).length} / ${o.workers.length} online`, { ic: "cpu" }),
      stat("KI-Netz gesamt", `${fmtNum(o.network.online)} PCs online`, { ic: "server", sub: `${fmtNum(o.network.members)} Mitglieder · ${fmtNum(o.network.models)} Modelle` })),
    myWorkers(o.workers, me),
    me.member ? card([h("h3", icon("users"), "Teilen")],
      h("label.row", { style: { gap: "8px", alignItems: "flex-start" } }, share,
        h("span", "Meine Anfragen dürfen auch PCs anderer Mitglieder rechnen (schneller, mehr Modelle). Aus: nur vertrauenswürdige PCs von jrn und deine eigenen sehen deine Anfragen."))) : null,
    myJobs(o.jobs));
}

function myWorkers(list, me) {
  const add = () => formModal("PC ins KI-Netz bringen", [
    { name: "name", label: "Name des PCs", placeholder: "z. B. Gaming-PC", required: true, max: 80 },
    { name: "par", label: "Gleichzeitige Aufgaben", type: "number", value: 1, min: 1 },
  ], async (v) => {
    const r = await rpc("nx_ai_my_worker_create", { p_name: v.name, p_max_parallel: Number(v.par) || 1 });
    setupModal(v.name, r.token);
  }, { submit: "Token erzeugen" });
  return card([h("h3", icon("cpu"), "Meine PCs im KI-Netz"), me.member || me.admin ? h("button.btn.primary.sm", { onclick: add }, icon("plus"), "PC hinzufügen") : null],
    list.length ? h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "PC"), h("th", "Status"), h("th", "Modelle"), h("th", "Erledigt (24 h)"), h("th", ""))),
      h("tbody", list.map((w) => h("tr", h("td", h("strong", w.name), h("div.faint", `${w.prefix}… · ${w.trusted ? "vertrauenswürdig" : "Community"}`)),
        h("td", w.online ? h("span.badge.b-ok", w.running ? `Online · ${w.running} läuft` : "Online") : h("span.badge.b-idle", w.last_seen ? `Offline · ${fmtAgo(w.last_seen)}` : "Noch nie verbunden")),
        h("td", (w.models || []).join(", ") || "–"), h("td", fmtNum(w.done_24h)),
        h("td", h("button.btn.ghost.sm", { title: "Entfernen", onclick: async () => {
          if (await confirmDialog("PC entfernen?", `${w.name} holt danach keine Aufgaben mehr. Das Token wird ungültig.`, { ok: "Entfernen" })) {
            rpc("nx_ai_my_worker_revoke", { p_id: w.id }).then(reload, toastErr); } } }, icon("trash"))))))))
      : empty("cpu", "Noch kein PC", "Bring deinen PC ins Netz: Er holt sich Aufgaben selbst ab (kein offener Port, kein VPN) und du bekommst +100 Anfragen am Tag."));
}

// Token einmal zeigen + Setup für Windows, Linux, macOS und Claude Code
function setupModal(name, token) {
  const win = `powershell -ExecutionPolicy Bypass -Command "iwr ${RAW}/install-windows.ps1 -OutFile $env:TEMP\\ki.ps1; & $env:TEMP\\ki.ps1"`;
  const lin = `curl -fsSL ${RAW}/setup-linux.sh -o /tmp/ki.sh && sudo bash /tmp/ki.sh pc`;
  const claude = "Claude Code: „Bring diesen PC ins KI-Netz“ (Skill homelab-knoten) – das Token gibst du nur ein, wenn das Skript danach fragt.";
  const row = (label, cmd) => h("div.field", h("label", label), h("div.row", { style: { gap: "6px" } },
    h("pre.code", { style: { flex: "1", whiteSpace: "pre-wrap", margin: 0 } }, cmd), h("button.btn.sm", { onclick: () => copyText(cmd) }, "Kopieren")));
  modal(`Token für ${name}`, h("div.stack", { style: { gap: "10px" } },
    h("div.banner.warn", "Wird nur jetzt angezeigt. Nexus speichert nur einen Hash."),
    h("div.row", { style: { gap: "6px" } }, h("input.input", { value: token, readonly: true, style: { fontFamily: "monospace" }, onfocus: (e) => e.target.select() }),
      h("button.btn", { onclick: () => copyText(token) }, "Kopieren")),
    h("p", { style: { margin: 0 } }, "Auf dem PC ausführen. Das Skript fragt nach dem Token (unsichtbare Eingabe) und legt es nur lokal ab. Voraussetzung: Ollama (ollama.com) mit mindestens einem Modell."),
    row("Windows (PowerShell)", win), row("Linux / macOS (Terminal)", lin), h("p.faint", { style: { margin: 0, fontSize: "12px" } }, claude)), { onClose: reload });
}

function myJobs(list) {
  if (!list.length) return null;
  return card([h("h3", icon("activity"), "Meine letzten Anfragen")],
    h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Wann"), h("th", "Modell"), h("th", "Dauer"), h("th", "Status"))),
      h("tbody", list.map((j) => { const [t, c] = JOB[j.status] || [j.status, "b-idle"];
        const dur = j.finished_at ? Math.max(0, Math.round((new Date(j.finished_at) - new Date(j.created_at)) / 1000)) : null;
        return h("tr", h("td", fmtAgo(j.created_at)), h("td", j.model || j.kind), h("td", dur === null ? "–" : `${dur} s`), h("td", h("span.badge", { class: c, title: j.error || "" }, t))); })))));
}

// ---------------- Live-Tracker der Creator Engine ----------------
const TRACK = [
  ["cpu_pct", "Prozessor", "%", "cpu"], ["mem_pct", "Arbeitsspeicher", "%", "server"], ["gpu_util_pct", "Grafikkarte", "%", "zap"],
  ["gpu_power_w", "Strom (Grafikkarte)", "W", "zap"], ["gpu_temp_c", "Temperatur (GPU)", "°C", "activity"], ["gpu_mem_pct", "Grafikspeicher", "%", "layers"],
];
const derive = (m) => ({ ...m,
  mem_pct: m.memory_total_mb ? Math.round((m.memory_used_mb / m.memory_total_mb) * 100) : null,
  gpu_mem_pct: m.gpu_mem_total_mb ? Math.round((m.gpu_mem_used_mb / m.gpu_mem_total_mb) * 100) : null });

export function trackerCard(app) {
  const body = h("div", h("div.spinner"));
  const draw = async () => {
    let rows = [], cur = null;
    try {
      const since = new Date(Date.now() - 2 * 3600e3).toISOString();
      [rows, cur] = await Promise.all([
        q(sb.from("nx_app_metrics").select("at,data").eq("app_id", app.id).gt("at", since).order("at").limit(240)),
        q(sb.from("nx_apps").select("metrics,last_seen").eq("id", app.id).maybeSingle())]);
    } catch (e) { body.replaceChildren(h("div.faint", `Tracker nicht verfügbar: ${e.message || e}`)); return; }
    const now = derive(cur?.metrics || {});
    const series = (k) => rows.map((r) => derive(r.data || {})[k]).filter((x) => typeof x === "number");
    const tiles = TRACK.filter(([k]) => typeof now[k] === "number" || series(k).length);
    body.replaceChildren(tiles.length ? h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 170px), 1fr))" } },
      tiles.map(([k, label, unit, ic]) => { const s = series(k);
        return h("div.card", { style: { padding: "12px" } }, h("div.faint", { style: { fontSize: "12px", display: "flex", gap: "6px", alignItems: "center" } }, icon(ic), label),
          h("div", { style: { fontSize: "20px", fontWeight: 650 } }, typeof now[k] === "number" ? fmtNum(now[k]) : "–", h("small.faint", ` ${unit}`)),
          s.length > 1 ? sparkline(s, { height: 28 }) : null); }))
      : h("div.faint", "Noch keine Messwerte. Sie kommen, sobald die Creator Engine (neue Version) mit der App-Zentrale verbunden ist."));
  };
  draw();
  // Live: alle 20 s neu, solange die Karte zu sehen ist
  const t = setInterval(() => { if (!body.isConnected) clearInterval(t); else if (!document.hidden) draw(); }, 20000);
  return card([h("h3", icon("activity"), "Live-Tracker · PC der Creator Suite"), h("span.faint", { style: { fontSize: "12px" } }, cur(app))], body);
}
const cur = (app) => app.last_seen ? `zuletzt ${fmtAgo(app.last_seen)} · Verlauf 2 h` : "noch kein Lebenszeichen";
