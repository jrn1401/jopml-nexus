// Creator Suite · KI – Eingang ins KI-Netz: Google-Anmeldung → Zugangsschlüssel einlösen oder kostenlos beitreten.
// Einen eigenen Chat gibt es hier nicht mehr: Der eine KI-Chat für alles ist die Creator Suite (studio/). Einladungslinks
// ki.html#k=… bleiben gültig. Daten nur über RPCs nx_ai_*.
import { sb, rpc } from "./lib/api.js";
import { h, icon, clear, toast, toastErr, errMsg } from "./lib/ui.js";

const root = document.getElementById("root");
const KEY_RE = /^nxz_[0-9a-f]{48}$/;
const STUDIO = "studio/";
const TIER = { basis: "Basis", freund: "Freund", abo: "Abo" };

// Schlüssel aus dem Link (#k=…) übernehmen und sofort aus der Adresszeile entfernen
let pendingKey = "";
try {
  const m = location.hash.match(/k=(nxz_[0-9a-f]{48})/);
  if (m) { pendingKey = m[1]; sessionStorage.setItem("ki:key", m[1]); history.replaceState(null, "", location.pathname); }
  else pendingKey = sessionStorage.getItem("ki:key") || "";
} catch { /* privat */ }

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return renderLogin();
  let me;
  try { me = await rpc("nx_ai_me"); } catch (e) { return renderError(e); }
  if (!me.google) return renderLogin("Bitte mit einem Google-Konto anmelden (Gastzugänge sind nicht möglich).");
  if (!me.member) return renderRedeem();
  if (me.blocked) return renderError(new Error("Dein Zugang ist gesperrt. Bitte wende dich an den Admin."));
  return renderApp(me);
}

function shell(...kids) {
  return clear(root, h("div.ki-wrap", h("div.ki-top", h("h1", "Creator Suite · KI"),
    h("div.row", { style: { gap: "6px" } }, h("a.btn.ghost.sm", { href: "./#/kinetz" }, "Nexus"), h("a.btn.sm", { href: "studio/" }, "Creator Suite"),
      h("button.btn.ghost.sm", { onclick: async () => { await sb.auth.signOut(); location.reload(); } }, "Abmelden"))), ...kids));
}

function renderError(e) { shell(h("div.banner.bad", errMsg(e)), h("button.btn", { onclick: start }, icon("refresh"), "Erneut versuchen")); }

async function renderLogin(note) {
  const gbox = h("div", { style: { minHeight: "48px", display: "flex", justifyContent: "center" } });
  clear(root, h("div.ki-wrap", { style: { justifyContent: "center", maxWidth: "440px" } },
    h("h1", "Creator Suite · KI"),
    h("p.muted", "KI-Anfragen an dein eigenes Rechner-Netz: privat, kostenlos, ohne VPN."),
    note ? h("div.banner.warn", note) : null,
    pendingKey ? h("div.banner.ok", "Zugangsschlüssel erkannt – nach der Anmeldung wird er deinem Google-Konto zugeordnet.") : null,
    gbox, h("p.faint", { style: { fontSize: "12px" } }, "Du meldest dich direkt bei Google an. Gespeichert werden nur E-Mail-Adresse und deine Anfragen.")));
  try { const { googleButton } = await import("./lib/gsi.js"); await googleButton(gbox, { onDone: () => start() }); }
  catch { gbox.replaceChildren(h("button.btn.primary", { onclick: () => sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname } }) }, "Mit Google anmelden")); }
}

function renderRedeem() {
  const inp = h("input.input", { placeholder: "nxz_…", value: pendingKey, autocomplete: "off", spellcheck: "false", "aria-label": "Zugangsschlüssel", style: { fontFamily: "monospace" } });
  const btn = h("button.btn.primary", { onclick: async () => {
    const code = inp.value.trim().toLowerCase();
    if (!KEY_RE.test(code)) return toast("Der Schlüssel beginnt mit nxz_ und hat 52 Zeichen", "err");
    btn.disabled = true;
    try {
      const r = await rpc("nx_ai_redeem", { p_code: code });
      if (!r.ok) throw new Error(r.error);
      try { sessionStorage.removeItem("ki:key"); } catch { /* privat */ }
      toast(r.already ? "Du bist schon freigeschaltet" : "Freigeschaltet – der Schlüssel gehört jetzt zu deinem Konto");
      start();
    } catch (e) { toastErr(e); btn.disabled = false; }
  } }, "Freischalten");
  const join = h("button.btn", { onclick: async () => {
    join.disabled = true;
    try { await rpc("nx_ai_join"); toast("Willkommen im KI-Netz"); start(); } catch (e) { toastErr(e); join.disabled = false; }
  } }, "Kostenlos beitreten");
  shell(h("div.card.stack", { style: { gap: "10px" } }, h("h3", { style: { margin: 0 } }, "Zugangsschlüssel einlösen"),
    h("p.muted", { style: { margin: 0 } }, "Den Schlüssel bekommst du von jrn. Er gilt genau einmal und ist danach fest mit diesem Google-Konto verbunden. Mit Schlüssel ist die Rechenleistung kostenlos (200 Anfragen am Tag)."),
    inp, h("div.row", btn)),
    h("div.card.stack", { style: { gap: "10px" } }, h("h3", { style: { margin: 0 } }, "Ohne Schlüssel beitreten"),
      h("p.muted", { style: { margin: 0 } }, "Jeder mit Google-Konto kann mitmachen: 20 Anfragen am Tag, Creator Suite inklusive. Wer einen eigenen PC ins KI-Netz bringt, bekommt +100 Anfragen pro PC."),
      h("div.row", join)));
}

// Mitglied: weiter in den einen KI-Chat der Creator Suite (automatisch nach kurzer Zeit)
function renderApp(me) {
  const go = () => location.assign(STUDIO);
  shell(h("div.card.stack", { style: { gap: "10px" } },
    h("h3", { style: { margin: 0 } }, icon("sparkles"), "Der KI-Chat ist jetzt in der Creator Suite"),
    h("p.muted", { style: { margin: 0 } }, "Ein Chat für alles: Video, Bilder, Musik, Programmieren und Fragen. Die KI erkennt selbst, was du willst, und startet das passende Werkzeug. Das KI-Netz, deine Schlüssel und dein Verlauf sind dort mit dabei."),
    h("div.row", { style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } },
      h("span.badge.b-ok", `Stufe ${TIER[me.tier] || "Mitglied"}`),
      me.daily_limit != null ? h("span.faint", `Heute ${me.used_today ?? 0} / ${me.daily_limit}`) : null),
    h("div.row", h("button.btn.primary", { onclick: go }, icon("film"), "Zum KI-Chat in der Creator Suite"))));
  setTimeout(go, 2500);
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") start(); });
start().catch(renderError);
