// KI-Netz · Creator Suite: Die Creator Suite läuft über das KI-Netz. Übersicht wie bisher beim KI-Netz (Rechner,
// Warteschlange, Zugangsschlüssel, Mitglieder, Agenten-Schlüssel) plus Status der Engine; Reiter „Creator Suite“ zeigt
// das Studio (unter studio/) direkt in Nexus, „Creator Suite öffnen“ oben rechts im ganzen Fenster, von dort führt
// „Zurück zu Nexus · KI-Netz“ wieder hierher. Daten nur über RLS (eigene Zeilen) und die RPCs nx_ai_* / nx_app_*.
import { sb, q } from "../lib/api.js";
import { h, icon, fmtAgo } from "../lib/ui.js";
import { liveStatus } from "./apps.js";
import { loadOverview, kinetzStats, missingNote, myApps, invites, members, workers, recent, agentKeys } from "./kinetz.js";

const TABS = [["uebersicht", "Übersicht"], ["studio", "Creator Suite"], ["login", "Anmeldung"]];
const STUDIO = "studio/";
const card = (headKids, ...body) => h("div.card", h("div.card-head", ...headKids), h("div.card-body", ...body));

export default async function creatorView({ args }) {
  const tab = TABS.some(([k]) => k === args?.[0]) ? args[0] : "uebersicht";
  const bar = h("div.tabs", { role: "tablist" }, TABS.map(([k, t]) =>
    h("button", { role: "tab", class: tab === k ? "on" : "", "aria-selected": tab === k, onclick: () => { location.hash = k === "uebersicht" ? "#/kinetz" : `#/kinetz/${k}`; } }, t)));
  const body = await ({ uebersicht, studio, login })[tab]();
  return h("div.stack", { style: { gap: "16px" } }, head(), bar, body);
}

function head() {
  return h("div.page-head", h("div", h("h1", "KI-Netz · Creator Suite"),
    h("p", "Die Creator Suite läuft über das KI-Netz: Supabase verteilt die Aufgaben, deine PCs und der Oracle-Server rechnen, Oracle archiviert verschlüsselt. Kein offener Port, kein VPN für KI-Anfragen.")),
    h("div.row", { style: { gap: "6px", flexWrap: "wrap" } },
      h("a.btn", { href: "ki.html", target: "_blank", rel: "noopener" }, icon("sparkles"), "KI-Chat"),
      h("a.btn.primary", { href: STUDIO }, icon("film"), "Creator Suite öffnen")));
}

async function creatorApp() {
  try {
    const list = await q(sb.from("nx_apps").select("id,name,status,status_text,version,host,poll_seconds,last_seen").ilike("name", "%creator%").order("last_seen", { ascending: false, nullsFirst: false }).limit(1));
    return list[0] || null;
  } catch { return null; }
}

// ---------------- Übersicht (KI-Netz wie bisher + Engine) ----------------
async function uebersicht() {
  const [app, o, apps] = await Promise.all([creatorApp(), loadOverview(), myApps()]);
  if (o === "missing") return missingNote();
  const engine = engineCard(app);
  if (!o) return h("div.stack", { style: { gap: "16px" } }, engine, agentKeys(apps), app ? await notes(app) : null);
  return h("div.stack", { style: { gap: "16px" } }, engine, kinetzStats(o),
    invites(o.invites), members(o.members), workers(o.workers), recent(o.recent), agentKeys(apps), app ? await notes(app) : null);
}

// Creator Engine auf dem PC (App-Zentrale): Status und Weg ins Studio.
function engineCard(app) {
  const s = app ? liveStatus(app) : null;
  return card([h("h3", icon("film"), "Creator Suite"), h("a.btn.primary.sm", { href: STUDIO }, icon("external"), "Öffnen")],
    h("div.row", { style: { gap: "12px", flexWrap: "wrap", alignItems: "center" } },
      s ? h("span.badge", { class: s.cls }, `Engine ${s.label}`) : h("span.badge.b-idle", "Engine noch nicht verbunden"),
      app?.version ? h("span.faint", `v${app.version}`) : null,
      app?.last_seen ? h("span.faint", `zuletzt ${fmtAgo(app.last_seen)}`) : null,
      h("span.faint", { style: { flex: "1", minWidth: "220px" } }, "Studio läuft in Nexus, die Engine auf dem PC (über Tailscale). Anmeldung automatisch mit deinem Nexus-Konto."),
      h("a.btn.sm", { href: "#/kinetz/studio" }, "Hier anzeigen"),
      app ? h("a.btn.ghost.sm", { href: `#/apps/${app.id}` }, "App-Zentrale") : null));
}

// Letzte Nachrichten zwischen Claude (Chat) und Claude Code über den Agenten-Schlüssel.
async function notes(app) {
  let list = [];
  try { list = await q(sb.from("nx_app_logs").select("at,source,message").eq("app_id", app.id).like("source", "agent:%").order("at", { ascending: false }).limit(6)); } catch { return null; }
  if (!list.length) return null;
  return card([h("h3", icon("bot"), "Notizen von Claude und Claude Code")],
    h("div.stack", { style: { gap: "8px" } }, list.map((n) => h("div", h("div.faint", { style: { fontSize: "12px" } }, `${n.source.replace(/^agent:/, "")} · ${fmtAgo(n.at)}`), h("div", { style: { whiteSpace: "pre-wrap" } }, n.message)))));
}

// ---------------- Studio ----------------
async function studio() {
  const frame = h("iframe", { src: STUDIO, title: "Creator Suite Studio", allow: "microphone; clipboard-read; clipboard-write; fullscreen",
    style: { width: "100%", height: "calc(100vh - 230px)", minHeight: "520px", border: "1px solid var(--line)", borderRadius: "12px", background: "#0b0b0f" } });
  return h("div.stack", { style: { gap: "10px" } },
    h("div.row", { style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } },
      h("span.faint", { style: { fontSize: "13px", flex: "1" } }, "Anmeldung läuft automatisch über dein Nexus-Konto. Die Engine auf dem PC muss an sein und das Gerät in Tailscale verbunden."),
      h("a.btn.sm", { href: STUDIO }, icon("external"), "Vollbild")),
    frame);
}

// ---------------- Anmeldung ----------------
async function login() {
  return card([h("h3", icon("key"), "So kommen Leute in die Creator Suite")],
    h("ol", { style: { margin: 0, paddingLeft: "18px", lineHeight: 1.7 } },
      h("li", "Unter Übersicht › Zugangsschlüssel einen Schlüssel erzeugen und den Link verschicken (WhatsApp, Mail, Teilen)."),
      h("li", "Die Person öffnet den Link und meldet sich mit Google an. Der Schlüssel gilt genau einmal und gehört danach zu ihrem Konto."),
      h("li", "Mit demselben Google-Konto ist sie in Nexus, im KI-Chat und in der Creator Suite angemeldet (Creator Suite übernimmt die Nexus-Anmeldung automatisch)."),
      h("li", "Fürs Studio braucht sie zusätzlich eine Einladung in der Creator Suite (Studio › Einstellungen › Benutzer) – das Studio bleibt, wie es programmiert ist."),
      h("li", "In der Creator Suite führt „Zurück zu Nexus · KI-Netz“ (Seitenleiste) wieder hierher.")),
    h("p.faint", { style: { margin: "10px 0 0", fontSize: "13px" } }, "Claude und Claude Code arbeiten mit einem Agenten-Schlüssel (Übersicht › Agenten-Schlüssel): nur lesen und Befehle aus dem Manifest, läuft ab, sofort widerrufbar."));
}
