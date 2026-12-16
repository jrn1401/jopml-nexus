// #/ki-link – Persönlicher KI-Link: Claude, ChatGPT und Gemini arbeiten direkt im eigenen Nexus-Konto
// (Aufgaben, Events planen, Projekte, Websites lesen, Ideen in den Ideen-Vault). Für alle Nutzer, Admin und Gäste mit Konto.
// Technik: Remote-MCP-Server (Edge Function nx-mcp), Token nxm_… im Link, nur als Hash gespeichert, jederzeit widerrufbar.
import { rpc } from "../lib/api.js";
import { h, icon, clear, fmtAgo, fmtDate, formModal, confirmDialog, toast, toastErr, copyText, modal, naNote } from "../lib/ui.js";
import { CONFIG } from "../config.js";

export const mcpUrl = (token) => `${CONFIG.supabaseUrl}/functions/v1/nx-mcp/${token}`;

// Schritt-für-Schritt je KI. {URL} wird durch den Link ersetzt.
export const CLIENTS = [
  { id: "chatgpt", name: "ChatGPT", steps: [
    "ChatGPT im Browser öffnen › Einstellungen › Apps & Konnektoren › Erweitert › „Entwicklermodus“ einschalten (Plus, Pro, Business).",
    "Unter Apps & Konnektoren auf „Erstellen“ tippen, Name „Nexus“, bei „MCP-Server-URL“ deinen Link einfügen.",
    "Authentifizierung: „Keine“ (der Schlüssel steckt im Link). Haken bei „Ich vertraue dieser App“ setzen, speichern.",
    "Im Chat über „+“ › Entwicklermodus › Nexus einschalten und z. B. schreiben: „Plane mein Event am 6. März in Nexus.“",
  ] },
  { id: "claude", name: "Claude", steps: [
    "claude.ai › Einstellungen › Konnektoren › „Eigenen Konnektor hinzufügen“.",
    "Name „Nexus“, bei „Remote-MCP-Server-URL“ deinen Link einfügen, Hinzufügen.",
    "Im Chat unter „Suchen und Tools“ Nexus einschalten. Claude fragt vor jedem Eintrag nach.",
  ], code: "claude mcp add --transport http nexus {URL}", codeLabel: "Claude Code (Terminal):" },
  { id: "gemini", name: "Gemini", steps: [
    "Gemini CLI: Datei ~/.gemini/settings.json öffnen (oder anlegen) und den Block unten einfügen.",
    "Gemini CLI neu starten, mit /mcp prüfen: „nexus“ sollte grün sein.",
    "Die Gemini-App im Browser kann noch keine eigenen MCP-Server einbinden – dafür ChatGPT oder Claude nutzen.",
  ], code: '{\n  "mcpServers": {\n    "nexus": { "httpUrl": "{URL}" }\n  }\n}', codeLabel: "settings.json:" },
  { id: "andere", name: "Andere", steps: [
    "Jede App mit MCP-Unterstützung (Cursor, VS Code, LM Studio, n8n …): neuen MCP-Server vom Typ „Streamable HTTP“ mit deinem Link anlegen.",
    "Alternativ Link ohne Schlüssel + Kopfzeile „Authorization: Bearer nxm_…“.",
  ] },
];

const TOOLS_INFO = [
  ["check", "Aufgaben", "lesen, anlegen, abhaken"],
  ["calendar", "Events", "planen, Ablauf, Kosten, Einnahmen, Schichten, Technik"],
  ["folder", "Projekte", "lesen und anlegen"],
  ["globe", "Websites", "lesen und Verbesserungen vorschlagen"],
  ["sparkles", "Ideen", "in deinen Ideen-Vault legen und lesen"],
];

function guide(url) {
  const body = h("div");
  const tabs = h("div.tabs");
  const show = (c) => {
    tabs.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.id === c.id));
    clear(body, h("ol", { style: { paddingLeft: "20px", lineHeight: 1.6 } }, c.steps.map((s) => h("li", s))),
      c.code ? [h("div.faint", { style: { fontSize: "13px", marginTop: "6px" } }, c.codeLabel),
        h("pre.mono", { style: { whiteSpace: "pre-wrap", wordBreak: "break-all", padding: "10px", borderRadius: "8px", background: "var(--bg-2, rgba(127,127,127,.12))" } }, c.code.replace("{URL}", url || "<dein Link>")),
        url ? h("button.btn.sm", { onclick: () => copyText(c.code.replace("{URL}", url)) }, icon("copy"), "Kopieren") : null] : null);
  };
  CLIENTS.forEach((c) => tabs.append(h("button", { dataset: { id: c.id }, onclick: () => show(c) }, c.name)));
  show(CLIENTS[0]);
  return h("div", tabs, body);
}

function showNewLink(token, admin) {
  const url = mcpUrl(token);
  const inp = h("input.input.mono", { value: url, readonly: true, onfocus: (e) => e.target.select(), "aria-label": "Dein KI-Link" });
  modal("Dein KI-Link", h("div",
    naNote("Dieser Link ist ein Schlüssel zu deinem Konto. Er wird nur jetzt angezeigt – kopiere ihn und gib ihn nicht weiter. Verloren? Einfach widerrufen und neu erzeugen.", "lock"),
    h("div.row", { style: { gap: "8px", margin: "12px 0" } }, inp, h("button.btn.primary", { onclick: () => copyText(url) }, icon("copy"), "Kopieren")),
    admin ? h("p.faint", { style: { fontSize: "13px" } }, "Du bist Admin: Die KI arbeitet mit den Daten des Control Centers (Aufgaben, Events, Projekte).") : null,
    h("h4", { style: { margin: "14px 0 6px" } }, "So verbindest du deine KI"), guide(url)), { wide: true });
}

export async function kiLinkPage() {
  const root = h("div");
  async function load() {
    let links;
    try { links = await rpc("nx_mcp_links_list"); }
    catch (e) { return clear(root, head(), naNote(`KI-Links sind noch nicht freigeschaltet (${e.message}).`, "alert")); }
    const active = links.filter((l) => !l.revoked_at && !(l.expires_at && new Date(l.expires_at) < new Date()));
    clear(root, head(),
      h("div.grid.g-2", { style: { alignItems: "start", marginBottom: "16px" } },
        h("section.card", h("div.card-head", h("h3", "Was deine KI damit kann")), h("div.card-body", h("div.list",
          TOOLS_INFO.map(([ic, t, s]) => h("div.list-item", h("div.li-icon", icon(ic)), h("div.li-main", h("div.li-title", t), h("div.li-sub", s))))),
          h("p.faint", { style: { fontSize: "13px", marginTop: "8px" } }, "Löschen ist über den KI-Link nie möglich. Pro Link höchstens 120 Aufrufe pro Minute."))),
        h("section.card", h("div.card-head", h("h3", "Anleitung"), h("span.sub", "ChatGPT · Claude · Gemini")), h("div.card-body", guide(null)))),
      h("section.card", h("div.card-head", h("h3", `Deine KI-Links (${active.length} aktiv)`)), h("div.card-body",
        links.length ? h("div.list", links.map((l) => {
          const dead = l.revoked_at || (l.expires_at && new Date(l.expires_at) < new Date());
          return h("div.list-item", { style: dead ? { opacity: 0.55 } : null },
            h("div.li-icon", icon(dead ? "x" : "link")),
            h("div.li-main",
              h("div.li-title", l.label, " ", h("span.tag", l.can_write ? "lesen + eintragen" : "nur lesen"), l.revoked_at ? h("span.tag", "widerrufen") : dead ? h("span.tag", "abgelaufen") : null),
              h("div.li-sub", `${l.prefix}… · erstellt ${fmtDate(l.created_at)}${l.expires_at ? ` · gültig bis ${fmtDate(l.expires_at)}` : ""} · ${l.last_used_at ? `zuletzt ${fmtAgo(l.last_used_at)}${l.last_client ? ` von ${l.last_client}` : ""} · ${l.calls} Aufrufe` : "noch nie benutzt"}`)),
            dead ? null : h("button.btn.sm.ghost", { onclick: async () => {
              if (!(await confirmDialog("KI-Link widerrufen?", `„${l.label}“ funktioniert danach sofort nicht mehr. Die KI, die ihn nutzt, verliert den Zugriff.`, { ok: "Widerrufen" }))) return;
              try { await rpc("nx_mcp_link_revoke", { p_id: l.id }); toast("Widerrufen"); load(); } catch (e) { toastErr(e); }
            } }, "Widerrufen"));
        })) : h("div.empty", icon("link"), h("div.t", "Noch kein KI-Link"), h("div.s", "Erzeuge einen Link und füge ihn in ChatGPT, Claude oder Gemini ein."), newBtn()))));
  }
  const newBtn = () => h("button.btn.primary", { onclick: () => formModal("Neuer KI-Link", [
    { name: "label", label: "Name (für welche KI?)", value: "ChatGPT", required: true, max: 60 },
    { name: "days", label: "Gültig für", type: "select", value: "90", options: [["30", "30 Tage"], ["90", "90 Tage"], ["365", "1 Jahr"]] },
    { name: "ro", label: "Nur lesen (die KI darf nichts eintragen)", type: "checkbox", value: false },
  ], async (v) => {
    const r = await rpc("nx_mcp_link_create", { p_label: v.label, p_write: !v.ro, p_days: Number(v.days) });
    showNewLink(r.token, r.admin); load();
  }, { submit: "Link erzeugen" }) }, icon("plus"), "Neuer KI-Link");
  const head = () => h("div.page-head",
    h("div", h("h1", "KI-Link"), h("p", "Dein persönlicher Link für Claude, ChatGPT und Gemini: Die KI trägt direkt in dein Nexus ein, plant Events und hilft bei deinen Websites.")),
    h("div.actions", newBtn()));
  await load();
  return root;
}

export default async function kiLinkView() { return kiLinkPage(); }
