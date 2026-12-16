// Netz-Überblick: alles, was online ist oder sein sollte, auf einer Seite –
// Websites, eigene Apps/PCs, API-Schlüssel, KI-Netz, KI-Links und (nur Admin) Server.
// Jeder Bereich lädt für sich; fehlt eine Funktion (z. B. noch nicht live), wird sie still ausgelassen.
import { sb, q, rpc } from "../lib/api.js";
import { h, icon, fmtAgo, stat } from "../lib/ui.js";
import { liveStatus } from "./apps.js";
import { PL } from "../lib/connect.js";

const soft = (p) => p.then((v) => v, () => null);

/** Reine Auswertung (testbar): Zeilen → Einträge mit Zustand ok | bad | warn | idle. */
export function collect({ sites, apps, conns, servers, workers, links }, { admin = false, paths = {} } = {}) {
  const P = { sites: "#/websites", web: () => "#/websites", apps: "#/apps", keys: "#/verbindungen", servers: "#/servers", kinetz: "#/kinetz", kilink: "#/ki-link", ...paths };
  const out = [];
  for (const s of sites || []) out.push({ group: "Websites", name: s.name, href: P.web(s), state: s.up === true ? "ok" : s.up === false ? "bad" : "idle",
    sub: [s.url?.replace(/^https?:\/\//, ""), s.ms ? `${s.ms} ms` : null, s.live ? `${s.live} live` : null].filter(Boolean).join(" · ") || "noch nicht gemessen" });
  for (const a of apps || []) { const st = liveStatus(a); out.push({ group: "Apps & PCs", name: a.name, href: `${P.apps}/${a.id}`, state: st.dot === "warn" ? "warn" : st.dot,
    sub: [st.label, a.host, a.last_seen ? `zuletzt ${fmtAgo(a.last_seen)}` : null].filter(Boolean).join(" · ") }); }
  for (const w of workers || []) out.push({ group: "KI-Netz-Rechner", name: w.name, href: P.kinetz, state: w.online ? "ok" : w.last_seen ? "bad" : "idle",
    sub: [w.online ? "online" : w.last_seen ? `offline seit ${fmtAgo(w.last_seen)}` : "noch nie verbunden", w.role, w.running ? `${w.running} Aufgaben laufen` : null].filter(Boolean).join(" · ") });
  for (const c of conns || []) out.push({ group: "API-Schlüssel", name: c.provider === "custom" ? (c.label || "Eigener Schlüssel") : `${PL[c.provider]?.[1] ?? c.provider}${c.account || c.label ? " · " + (c.account || c.label) : ""}`, href: P.keys,
    state: c.status === "connected" ? "ok" : c.status === "error" ? "bad" : "idle", sub: c.status === "error" ? (c.last_error || "Fehler") : c.last_sync ? `abgerufen ${fmtAgo(c.last_sync)}` : "noch nicht abgerufen" });
  for (const l of links || []) if (!l.revoked_at) out.push({ group: "KI-Links", name: l.label || "KI-Link", href: P.kilink, state: l.expires_at && new Date(l.expires_at) < new Date() ? "warn" : "ok",
    sub: [l.last_client, l.last_used_at ? `benutzt ${fmtAgo(l.last_used_at)}` : "noch nicht benutzt", l.can_write ? "darf schreiben" : "nur lesen"].filter(Boolean).join(" · ") });
  if (admin) for (const s of servers || []) out.push({ group: "Server", name: s.name, href: P.servers, state: s.status === "online" ? "ok" : s.status === "warning" ? "warn" : ["offline", "error"].includes(s.status) ? "bad" : "idle",
    sub: [s.status, s.hostname, s.last_heartbeat ? `zuletzt ${fmtAgo(s.last_heartbeat)}` : null].filter(Boolean).join(" · ") });
  return out;
}

export function summary(items) {
  const n = (s) => items.filter((i) => i.state === s).length;
  const counted = items.filter((i) => i.state !== "idle").length;
  return { total: items.length, ok: n("ok"), bad: n("bad"), warn: n("warn"), idle: n("idle"), score: counted ? Math.round((n("ok") + n("warn") * 0.5) / counted * 100) : null };
}

const GROUP_ICON = { "Websites": "globe", "Apps & PCs": "box", "KI-Netz-Rechner": "cpu", "API-Schlüssel": "key", "KI-Links": "bot", "Server": "server" };
const EMPTY_HINT = {
  "Websites": ["Noch keine Website", "#/websites", "Website hinzufügen"],
  "Apps & PCs": ["Noch kein PC oder Programm verbunden", "#/apps", "App verbinden"],
  "API-Schlüssel": ["Noch kein API-Schlüssel", "#/verbindungen", "Schlüssel einfügen"],
  "KI-Links": ["Noch keine KI verbunden", "#/ki-link", "Claude/ChatGPT/Gemini verbinden"],
};

export default async function netzView({ admin: asAdmin } = {}) {
  const admin = asAdmin ?? !!(await soft(rpc("cc_is_admin")));
  const [sites, apps, conns, servers, aiAdmin, me, links] = await Promise.all([
    soft(rpc("cc_web_overview")),
    soft(q(sb.from("nx_apps").select("id,name,status,host,poll_seconds,last_seen").order("name"))),
    soft(q(sb.from("cc_connections").select("id,provider,label,account,status,last_sync,last_error").order("created_at"))),
    admin ? soft(q(sb.from("cc_servers").select("id,name,status,hostname,last_heartbeat").order("name"))) : null,
    admin ? soft(rpc("nx_ai_admin_overview")) : null,
    soft(rpc("nx_ai_me")),
    soft(rpc("nx_mcp_links_list")),
  ]);
  const workers = aiAdmin?.workers || me?.workers || [];
  const paths = admin ? { web: (s) => (s.source === "cc" ? `#/projects/${s.source_id}` : `#/web/${s.id}`), keys: "#/connections" } : { web: (s) => `#/web/${s.id}` };
  const items = collect({ sites, apps, conns, servers, workers, links }, { admin, paths });
  const sum = summary(items);
  const problems = items.filter((i) => i.state === "bad" || i.state === "warn");

  const groups = ["Websites", "Apps & PCs", "KI-Netz-Rechner", ...(admin ? ["Server"] : []), "API-Schlüssel", "KI-Links"];
  const card = (g) => {
    const rows = items.filter((i) => i.group === g);
    if (!rows.length && !EMPTY_HINT[g]) return null;
    const bad = rows.filter((r) => r.state === "bad").length;
    return h("section.card", h("div.card-head", h("h3", icon(GROUP_ICON[g]), ` ${g}`), h("span.faint", rows.length ? `${rows.length - bad}/${rows.length} in Ordnung` : "")),
      rows.length ? h("div.list", rows.map((r) => h("a.list-item", { href: r.href, style: { textDecoration: "none", color: "inherit" } },
        h("span.dot", { class: r.state }), h("div.li-main", h("div.li-title", r.name), h("div.li-sub", r.sub)), icon("chevronR"))))
        : h("div.na-note", icon("info"), h("div", `${EMPTY_HINT[g][0]} – `, h("a", { href: EMPTY_HINT[g][1] }, EMPTY_HINT[g][2]))));
  };
  const kiNote = me && me.signed_in ? h("div.na-note", icon("cpu"), h("div", me.member
    ? `KI-Netz: Mitglied${me.daily_limit ? ` · heute ${me.used_today ?? 0} von ${me.daily_limit} Anfragen` : ""}. `
    : "KI-Netz: noch nicht beigetreten. ", h("a", { href: "#/kinetz" }, me.member ? "Zum KI-Netz" : "Beitreten"))) : null;

  return h("div",
    h("div.page-head", h("div", h("h1", "Netz-Überblick"), h("p", "Websites, PCs, Apps, Schlüssel und KI-Verbindungen – alles auf einen Blick")),
      h("button.btn", { onclick: () => dispatchEvent(new Event("hashchange")) }, icon("refresh"), "Neu laden")),
    h("div.grid.g-4", { style: { marginBottom: "14px" } },
      stat("Gesamtzustand", sum.score === null ? "–" : `${sum.score}`, { ic: "activity", unit: sum.score === null ? "" : "%", sub: sum.score === null ? "noch nichts gemessen" : "in Ordnung" }),
      stat("In Ordnung", `${sum.ok}`, { ic: "check", sub: `von ${sum.total}` }),
      stat("Probleme", `${sum.bad + sum.warn}`, { ic: "alert", sub: sum.bad ? `${sum.bad} ausgefallen` : "nichts ausgefallen" }),
      stat("Unbekannt", `${sum.idle}`, { ic: "info", sub: "noch nicht verbunden/gemessen" })),
    problems.length ? h("div.banner.bad", { style: { marginBottom: "14px" } }, icon("alert"),
      h("div", h("strong", "Braucht Aufmerksamkeit: "), problems.slice(0, 8).map((p, k) => [k ? ", " : "", h("a", { href: p.href }, `${p.name} (${p.group})`)]))) : null,
    kiNote,
    h("div.grid.g-2", { style: { marginTop: "14px" } }, groups.map(card).filter(Boolean)));
}
