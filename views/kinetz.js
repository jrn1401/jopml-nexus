// KI-Netz-Bausteine für views/creator.js (#/kinetz): Zugangsschlüssel erzeugen und verschicken, Mitglieder, Rechenknoten, Warteschlange, Agenten-Schlüssel.
// Alles über die RPCs nx_ai_* (prüfen cc_is_admin bzw. den Besitzer). Klartext-Schlüssel werden genau einmal angezeigt.
import { sb, q, rpc } from "../lib/api.js";
import { CONFIG } from "../config.js";
import { h, icon, fmtAgo, fmtDateTime, fmtNum, empty, stat, toast, toastErr, modal, confirmDialog, formModal, copyText } from "../lib/ui.js";

const PAGE = "https://jrn1401.github.io/jopml-nexus/ki.html";
const TIER = { basis: "Basis", freund: "Freund", abo: "Abo" };
const KIND_LABEL = { chat: "Chat", generate: "Text", embed: "Embeddings", archive: "Tresor (Oracle)" };
const JOB = { queued: ["Wartet", "b-idle"], running: ["Läuft", "b-pri"], done: ["Fertig", "b-ok"], failed: ["Fehler", "b-bad"], cancelled: ["Abgebrochen", "b-idle"] };
const card = (headKids, ...body) => h("div.card", h("div.card-head", ...headKids), h("div.card-body", ...body));
const reload = () => window.dispatchEvent(new Event("hashchange"));

// Daten für die Admin-Ansicht; null = keine Admin-Rechte, "missing" = Migration fehlt.
export async function loadOverview() {
  try { return await rpc("nx_ai_admin_overview"); }
  catch (e) {
    const msg = String(e.message || e);
    if (/does not exist|Could not find the function/.test(msg)) return "missing";
    if (/Nur für Admins/.test(msg)) return null;
    throw e;
  }
}

export function kinetzStats(o) {
  const online = o.workers.filter((w) => w.online).length;
  return h("div.grid", { style: { gridTemplateColumns: "repeat(auto-fill, minmax(min(100%, 180px), 1fr))" } },
    stat("Rechner online", `${online} / ${o.workers.length}`, { ic: "cpu" }),
    stat("Mitglieder", fmtNum(o.members.length), { ic: "users" }),
    stat("Wartend / laufend", `${o.queue.queued} / ${o.queue.running}`, { ic: "clock" }),
    stat("Fertig (24 h)", fmtNum(o.queue.done_24h), { ic: "check", sub: o.queue.failed_24h ? `${o.queue.failed_24h} Fehler` : "keine Fehler" }),
    stat("Wartet auf Tresor", fmtNum(o.queue.waiting_archive), { ic: "lock", sub: "wird von Oracle abgeholt" }));
}

export const missingNote = () => h("div.card", empty("alert", "KI-Netz noch nicht eingerichtet",
  "Die Datenbank-Migration supabase/migrations/nx_ai_net.sql ist noch nicht eingespielt."));

export async function myApps() {
  try { return await q(sb.from("nx_apps").select("id,name").order("name")); } catch { return []; }
}

// Einmal-Anzeige eines Geheimnisses mit Kopieren. Neu laden erst beim Schließen: Ein Neuaufbau der Seite
// schließt alle offenen Fenster – sonst verschwände der Schlüssel, bevor man ihn sieht.
function secretBox(title, value, extra = [], onClose = reload) {
  modal(title, h("div.stack", { style: { gap: "10px" } },
    h("div.banner.warn", "Wird nur jetzt angezeigt. Nexus speichert nur einen Hash."),
    h("div.row", { style: { gap: "6px" } }, h("input.input", { value, readonly: true, style: { fontFamily: "monospace" }, onfocus: (e) => e.target.select() }),
      h("button.btn", { onclick: () => copyText(value) }, "Kopieren")), ...extra), { onClose });
}

// ---------------- Zugangsschlüssel ----------------
export function invites(list) {
  const create = () => formModal("Zugangsschlüssel erzeugen", [
    { name: "label", label: "Für wen? (nur für dich sichtbar)", placeholder: "z. B. Lisa", max: 120 },
    { name: "days", label: "Gültig zum Einlösen (Tage)", type: "number", value: 14, min: 1 },
  ], async (v) => {
    const r = await rpc("nx_ai_admin_invite_create", { p_label: v.label || null, p_days: Number(v.days) || 14 });
    const link = `${PAGE}#k=${r.code}`;
    const text = `Hier ist dein Zugang zu Creator Suite · KI. Öffne den Link und melde dich mit Google an – der Schlüssel gilt genau einmal und gehört danach zu deinem Konto:\n${link}`;
    secretBox("Zugangsschlüssel", r.code, [
      h("div.field", h("label", "Link zum Verschicken"), h("div.row", { style: { gap: "6px" } },
        h("input.input", { value: link, readonly: true, onfocus: (e) => e.target.select() }), h("button.btn", { onclick: () => copyText(link) }, "Kopieren"))),
      h("div.row", { style: { gap: "6px", flexWrap: "wrap" } },
        navigator.share ? h("button.btn.primary", { onclick: () => navigator.share({ title: "Creator Suite · KI", text }).catch(() => {}) }, icon("send"), "Teilen") : null,
        h("a.btn", { href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: "_blank", rel: "noopener" }, "WhatsApp"),
        h("a.btn", { href: `mailto:?subject=${encodeURIComponent("Dein Zugang zu Creator Suite · KI")}&body=${encodeURIComponent(text)}` }, "E-Mail")),
      h("p.faint", { style: { margin: 0, fontSize: "12px" } }, "Der Schlüssel steht hinter dem #. Dieser Teil wird nie an einen Server geschickt."),
    ]);
  }, { submit: "Erzeugen" });
  const state = (i) => i.revoked_at ? h("span.badge.b-idle", "Zurückgezogen") : i.redeemed_at ? h("span.badge.b-ok", `Eingelöst · ${i.redeemed_by_email || "Konto"}`)
    : new Date(i.expires_at) < new Date() ? h("span.badge.b-idle", "Abgelaufen") : h("span.badge.b-warn", `Offen bis ${fmtDateTime(i.expires_at)}`);
  return card([h("h3", icon("key"), "Zugangsschlüssel"), h("button.btn.primary.sm", { onclick: create }, icon("plus"), "Schlüssel erzeugen")],
    list.length ? h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Schlüssel"), h("th", "Für"), h("th", "Status"), h("th", "Erstellt"), h("th", ""))),
      h("tbody", list.map((i) => h("tr", h("td", h("code", `${i.prefix}…`)), h("td", i.label || "–"), h("td", state(i)), h("td", fmtAgo(i.created_at)),
        h("td", !i.redeemed_at && !i.revoked_at ? h("button.btn.ghost.sm", { onclick: async () => {
          if (await confirmDialog("Schlüssel zurückziehen?", "Er kann danach nicht mehr eingelöst werden.", { ok: "Zurückziehen" })) {
            rpc("nx_ai_admin_invite_revoke", { p_id: i.id }).then(reload, toastErr); } } }, "Zurückziehen") : null))))))
      : empty("key", "Noch keine Schlüssel", "Erzeuge einen Schlüssel und schick den Link per WhatsApp oder Mail."));
}

// ---------------- Mitglieder ----------------
export function members(list) {
  const act = (fn) => fn.then(() => { toast("Gespeichert"); reload(); }, toastErr);
  return card([h("h3", icon("users"), "Mitglieder")],
    list.length ? h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Konto"), h("th", "Seit"), h("th", "Heute"), h("th", "Status"), h("th", ""))),
      h("tbody", list.map((m) => h("tr", h("td", m.email, h("div.faint", `${TIER[m.tier] || "Freund"}${m.workers ? ` · ${m.workers} PC` : ""}`)), h("td", fmtAgo(m.joined_at)), h("td", `${m.used_today} / ${m.daily_limit}`),
        h("td", m.blocked ? h("span.badge.b-bad", "Gesperrt") : h("span.badge.b-ok", "Aktiv")),
        h("td", h("div.row", { style: { gap: "4px", justifyContent: "flex-end" } },
          h("button.btn.ghost.sm", { onclick: () => formModal("Tageslimit", [{ name: "n", label: "Anfragen pro Tag", type: "number", value: m.daily_limit, min: 0 }],
            (v) => rpc("nx_ai_admin_member_set", { p_user: m.user_id, p_blocked: null, p_daily_limit: Number(v.n) }).then(reload)) }, "Limit"),
          m.tier ? h("button.btn.ghost.sm", { title: "Basis ↔ Freund", onclick: () => act(rpc("nx_ai_admin_member_tier", { p_user: m.user_id, p_tier: m.tier === "basis" ? "freund" : "basis" })) }, m.tier === "basis" ? "Zu Freund" : "Zu Basis") : null,
          h("button.btn.ghost.sm", { onclick: () => act(rpc("nx_ai_admin_member_set", { p_user: m.user_id, p_blocked: !m.blocked, p_daily_limit: null })) }, m.blocked ? "Entsperren" : "Sperren"),
          h("button.btn.ghost.sm", { onclick: async () => { if (await confirmDialog("Mitglied entfernen?", `${m.email} braucht danach einen neuen Schlüssel.`, { ok: "Entfernen" })) act(rpc("nx_ai_admin_member_remove", { p_user: m.user_id })); } }, icon("trash")))))))))
      : empty("users", "Noch niemand freigeschaltet", "Mitglieder erscheinen hier, sobald sie einen Schlüssel eingelöst haben."));
}

// ---------------- Rechenknoten ----------------
export function workers(list) {
  const create = () => formModal("Rechner hinzufügen", [
    { name: "name", label: "Name", placeholder: "z. B. JARON-DESKTOP2 oder oracle-tresor", required: true, max: 80 },
    { name: "role", label: "Art", type: "select", value: "pc", options: [["pc", "PC (rechnet, wenn er an ist)"], ["oracle", "Oracle-Server (Tresor + rund um die Uhr)"]] },
    { name: "par", label: "Gleichzeitige Aufgaben", type: "number", value: 1, min: 1 },
  ], async (v) => {
    const kinds = v.role === "oracle" ? ["chat", "generate", "embed", "archive"] : ["chat", "generate", "embed"];
    const r = await rpc("nx_ai_admin_worker_create", { p_name: v.name, p_role: v.role, p_kinds: kinds, p_max_parallel: Number(v.par) || 1 });
    secretBox(`Token für ${v.name}`, r.token, [
      h("p", { style: { margin: 0 } }, v.role === "oracle" ? "Auf dem Oracle-Server im Ordner jopml-nexus:" : "Auf dem PC im Ordner jopml-nexus:"),
      h("pre.code", v.role === "oracle" ? "sudo bash tools/ki-netz/setup-linux.sh oracle"
        : "Windows:  powershell -ExecutionPolicy Bypass -File tools\\ki-netz\\install-windows.ps1\nLinux:    sudo bash tools/ki-netz/setup-linux.sh pc"),
      h("p.faint", { style: { margin: 0, fontSize: "12px" } }, "Das Skript fragt nach dem Token (unsichtbare Eingabe) und legt es nur lokal ab."),
    ]);
  }, { submit: "Token erzeugen" });
  return card([h("h3", icon("cpu"), "Rechenknoten"), h("button.btn.primary.sm", { onclick: create }, icon("plus"), "Rechner hinzufügen")],
    list.length ? h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Rechner"), h("th", "Status"), h("th", "Modelle"), h("th", "Kann"), h("th", ""))),
      h("tbody", list.map((w) => h("tr", h("td", h("strong", w.name), h("div.faint", `${w.role === "oracle" ? "Oracle" : "PC"} · ${w.prefix}…${w.trusted === false ? ` · Community (${w.owner || "?"})` : ""}`)),
        h("td", w.online ? h("span.badge.b-ok", w.running ? `Online · ${w.running} läuft` : "Online") : h("span.badge.b-idle", w.last_seen ? `Offline · ${fmtAgo(w.last_seen)}` : "Noch nie verbunden")),
        h("td", (w.models || []).join(", ") || "–"), h("td", (w.kinds || []).map((k) => KIND_LABEL[k] || k).join(", ")),
        h("td", h("button.btn.ghost.sm", { onclick: async () => {
          if (await confirmDialog("Rechner entfernen?", `${w.name} kann danach keine Aufgaben mehr holen. Laufende Aufgaben gehen zurück in die Warteschlange.`, { ok: "Entfernen" })) {
            rpc("nx_ai_admin_worker_revoke", { p_id: w.id }).then(reload, toastErr); } } }, icon("trash"))))))))
      : empty("cpu", "Noch kein Rechner", "Füge deinen PC und den Oracle-Server hinzu. Sie holen sich Aufgaben selbst ab, es muss kein Port geöffnet werden."));
}

export function recent(list) {
  if (!list.length) return null;
  return card([h("h3", icon("activity"), "Letzte Anfragen")],
    h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Wann"), h("th", "Wer"), h("th", "Modell"), h("th", "Rechner"), h("th", "Status"), h("th", ""))),
      h("tbody", list.map((j) => { const [t, c] = JOB[j.status] || [j.status, "b-idle"]; return h("tr", h("td", fmtAgo(j.created_at)), h("td", j.email), h("td", j.model || j.kind),
        h("td", j.worker || "–"), h("td", h("span.badge", { class: c, title: j.error || "" }, t)),
        h("td", ["queued", "running"].includes(j.status) ? h("button.btn.ghost.sm", { onclick: () => rpc("nx_ai_admin_job_cancel", { p_job: j.id }).then(reload, toastErr) }, "Abbrechen") : null)); })))));
}

// ---------------- Agenten-Schlüssel (Claude + Claude Code) ----------------
export function agentKeys(apps) {
  const box = h("div", h("div.spinner"));
  const load = async () => {
    let list = [];
    try { list = await rpc("nx_ai_agent_keys_list"); } catch (e) { box.replaceChildren(h("div.banner.bad", e.message)); return; }
    box.replaceChildren(list.length ? h("div.table-wrap", h("table.table", h("thead", h("tr", h("th", "Bezeichnung"), h("th", "App"), h("th", "Rechte"), h("th", "Läuft ab"), h("th", "Zuletzt"), h("th", ""))),
      h("tbody", list.map((k) => h("tr", h("td", h("strong", k.label), h("div.faint", `${k.prefix}…`)), h("td", k.app), h("td", k.scopes.map((s) => (s === "read" ? "Lesen" : "Befehle")).join(" + ")),
        h("td", k.revoked_at ? h("span.badge.b-idle", "Widerrufen") : new Date(k.expires_at) < new Date() ? h("span.badge.b-idle", "Abgelaufen") : fmtDateTime(k.expires_at)),
        h("td", k.last_used_at ? fmtAgo(k.last_used_at) : "nie"),
        h("td", !k.revoked_at ? h("button.btn.ghost.sm", { onclick: () => rpc("nx_ai_agent_key_revoke", { p_id: k.id }).then(() => { toast("Widerrufen"); load(); }, toastErr) }, "Widerrufen") : null))))))
      : empty("bot", "Noch kein Agenten-Schlüssel", "Damit können Claude hier und deine Claude-Code-Sitzung die Creator Suite in Nexus sehen und steuern."));
  };
  const create = () => {
    if (!apps.length) return toast("Zuerst die Creator Suite unter Apps verbinden", "err");
    formModal("Agenten-Schlüssel erzeugen", [
      { name: "app", label: "App", type: "select", options: apps.map((a) => [a.id, a.name]), value: apps.find((a) => /creator/i.test(a.name))?.id },
      { name: "label", label: "Bezeichnung", value: "Claude + Claude Code", required: true, max: 80 },
      { name: "cmd", label: "Darf Befehle aus dem Manifest der App schicken", type: "checkbox", value: true },
      { name: "days", label: "Gültig (Tage, max. 90)", type: "number", value: 30, min: 1 },
    ], async (v) => {
      const r = await rpc("nx_ai_agent_key_create", { p_app: v.app, p_label: v.label, p_scopes: v.cmd ? ["read", "command"] : ["read"], p_days: Number(v.days) || 30 });
      const snippet = `NEXUS_AGENT_KEY=${r.key}\n\n# Lesen (Status, Logs, Daten, Befehle):\ncurl -s ${CONFIG.supabaseUrl}/rest/v1/rpc/nx_ai_agent_app \\\n  -H "apikey: <öffentlicher Nexus-Schlüssel aus config.js>" -H "Content-Type: application/json" \\\n  -d '{"p_key":"'$NEXUS_AGENT_KEY'"}'\n\n# Befehl schicken (nur aus dem Manifest der App):\ncurl -s ${CONFIG.supabaseUrl}/rest/v1/rpc/nx_ai_agent_command ... -d '{"p_key":"…","p_action":"ping"}'`;
      secretBox("Agenten-Schlüssel", r.key, [
        h("p", { style: { margin: 0 } }, "Gib ihn Claude im Chat und der Claude-Code-Sitzung (dort als Umgebungsvariable NEXUS_AGENT_KEY, nie ins Repo). Er kann nichts löschen, keine Schlüssel erzeugen und keine Shell-Befehle ausführen."),
        h("pre.code", { style: { whiteSpace: "pre-wrap" } }, snippet),
        h("button.btn.sm", { onclick: () => copyText(snippet) }, "Anleitung kopieren"),
      ], load);
    }, { submit: "Erzeugen" });
  };
  load();
  return card([h("h3", icon("bot"), "Agenten-Schlüssel (Claude + Claude Code)"), h("button.btn.primary.sm", { onclick: create }, icon("plus"), "Schlüssel erzeugen")],
    h("p.muted", { style: { marginTop: 0 } }, "Ein Schlüssel für Claude hier und eine Claude-Code-Sitzung: liest Status, Logs und Daten der gewählten App und schickt nur Befehle aus ihrem Manifest. Läuft ab und ist sofort widerrufbar. Code-Änderungen laufen weiter über Pull-Requests."),
    box);
}
