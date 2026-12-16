// Creator Suite · KI – Website für KI-Anfragen über das KI-Netz (Supabase verteilt, PCs/Oracle rechnen, Oracle archiviert).
// Ablauf: Google-Anmeldung → Zugangsschlüssel einlösen (einmalig, danach ans Konto gebunden) → Fragen stellen.
// Daten: nur über RPCs nx_ai_* und die eigene Zeile in nx_ai_jobs (RLS); Ergebnisse kommen live per Realtime.
import { sb, rpc } from "./lib/api.js";
import { h, icon, clear, toast, toastErr, fmtAgo, md, errMsg, copyText } from "./lib/ui.js";

const root = document.getElementById("root");
const KEY_RE = /^nxz_[0-9a-f]{48}$/;
const STATUS = { queued: ["Wartet auf einen Rechner", "b-idle"], running: ["Wird berechnet", "b-pri"], done: ["Fertig", "b-ok"], failed: ["Fehler", "b-bad"], cancelled: ["Abgebrochen", "b-idle"] };

// Schlüssel aus dem Link (#k=…) übernehmen und sofort aus der Adresszeile entfernen
let pendingKey = "";
try {
  const m = location.hash.match(/k=(nxz_[0-9a-f]{48})/);
  if (m) { pendingKey = m[1]; sessionStorage.setItem("ki:key", m[1]); history.replaceState(null, "", location.pathname); }
  else pendingKey = sessionStorage.getItem("ki:key") || "";
} catch { /* privat */ }

const state = { model: localStorage.getItem("ki:model") || "", messages: [], channel: null };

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

async function renderApp(me) {
  let models = [];
  try { models = await rpc("nx_ai_models"); } catch { /* leer */ }
  if (models.length && !models.some((m) => m.model === state.model)) state.model = models[0].model;
  const onPick = () => { state.model = sel.value.trim(); localStorage.setItem("ki:model", state.model); };
  // Online-Modelle als Auswahl; ist kein Rechner online, darf ein Modellname eingetippt werden (Anfrage wartet dann)
  const sel = models.length
    ? h("select.input", { "aria-label": "Modell", style: { maxWidth: "280px" }, onchange: onPick },
        models.map((m) => h("option", { value: m.model, selected: m.model === state.model }, `${m.model} · ${m.nodes} Rechner${m.always_on ? " · rund um die Uhr" : ""}`)))
    : h("input.input", { value: state.model, placeholder: "Modell, z. B. qwen3.5:4b", "aria-label": "Modell", style: { maxWidth: "240px" }, onchange: onPick });
  const online = models.length ? h("span.badge.b-ok", `${models.length} Modell(e) online`) : h("span.badge.b-warn", "Gerade kein Rechner online – Anfragen warten bis zu 24 h");
  const chat = h("div.ki-chat");
  const ta = h("textarea.input", { placeholder: "Frag etwas …", rows: 2, "aria-label": "Nachricht", onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } } });
  const sendBtn = h("button.btn.primary", { onclick: () => send(), "aria-label": "Senden" }, icon("send"), "Senden");
  const hist = h("div.ki-hist");
  const used = h("span.faint", `Heute ${me.used_today} / ${me.daily_limit}`);
  shell(h("div.row", { style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } }, sel, online, used,
      h("button.btn.ghost.sm", { onclick: () => { state.messages = []; chat.replaceChildren(); } }, "Neues Gespräch")),
    chat, h("div.ki-input", ta, sendBtn),
    h("details", h("summary", "Verlauf (auch archivierte Anfragen aus dem Tresor)"), hist));
  for (const m of state.messages) chat.append(bubble(m.role, m.content));
  loadHistory(hist);

  async function send() {
    const text = ta.value.trim();
    if (!text) return;
    if (!state.model) return toast("Bitte ein Modell wählen", "err");
    state.messages.push({ role: "user", content: text });
    chat.append(bubble("user", text));
    ta.value = ""; sendBtn.disabled = true;
    const out = bubble("assistant", ""); chat.append(out);
    const meta = h("div.bubble-meta", h("span.badge.b-idle", "Wartet auf einen Rechner"));
    out.append(meta);
    try {
      const id = await rpc("nx_ai_submit", { p_kind: "chat", p_model: state.model, p_input: { messages: state.messages.slice(-40) } });
      const cancel = h("button.btn.ghost.sm", { onclick: () => rpc("nx_ai_cancel", { p_job: id }).catch(toastErr) }, "Abbrechen");
      meta.append(cancel);
      const job = await follow(id, (j) => {
        if (j.partial) setText(out, j.partial);
        meta.firstChild.replaceWith(badge(j.status));
      });
      cancel.remove();
      if (j_ok(job)) { setText(out, job.result.text || ""); state.messages.push({ role: "assistant", content: job.result.text || "" });
        meta.append(h("button.btn.ghost.sm", { onclick: () => copyText(job.result.text || "") }, "Kopieren")); }
      else { setText(out, job.error || STATUS[job.status]?.[0] || "Fehler"); state.messages.pop(); }
    } catch (e) { setText(out, errMsg(e)); state.messages.pop(); }
    finally { sendBtn.disabled = false; ta.focus(); }
  }
}
const j_ok = (j) => j.status === "done" && j.result;
const badge = (s) => { const [t, c] = STATUS[s] || [s, "b-idle"]; return h("span.badge", { class: c }, t); };
function bubble(role, text) { const b = h("div.bubble", { class: role === "user" ? "me" : "ai" }); setText(b, text); return b; }
function setText(b, text) { const meta = b.querySelector(".bubble-meta"); b.replaceChildren(b.classList.contains("me") ? document.createTextNode(text) : md(text)); if (meta) b.append(meta); }

// Aufgabe verfolgen: Realtime (nur eigene Zeilen dank RLS), zusätzlich Abfrage alle 4 s als Rückfall
function follow(id, onUpdate) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (j) => { if (done) return; if (["done", "failed", "cancelled"].includes(j.status)) { done = true; clearInterval(t); sb.removeChannel(ch); resolve(j); } };
    const ch = sb.channel(`ki-${id}`).on("postgres_changes", { event: "UPDATE", schema: "public", table: "nx_ai_jobs", filter: `id=eq.${id}` },
      (p) => { onUpdate(p.new); finish(p.new); }).subscribe();
    const poll = async () => {
      const { data } = await sb.from("nx_ai_jobs").select("id,status,partial,result,error").eq("id", id).maybeSingle();
      if (data) { onUpdate(data); finish(data); }
    };
    const t = setInterval(poll, 4000); poll();
  });
}

async function loadHistory(box) {
  const { data, error } = await sb.from("nx_ai_jobs").select("id,kind,model,input,status,result,error,created_at,archived_at")
    .neq("kind", "restore").order("created_at", { ascending: false }).limit(40);
  if (error) return box.replaceChildren(h("div.banner.bad", error.message));
  if (!data.length) return box.replaceChildren(h("p.faint", "Noch keine Anfragen."));
  box.replaceChildren(...data.map((j) => {
    const q = j.input?.messages?.at(-1)?.content || j.input?.prompt || (j.archived_at ? "(im Tresor)" : "–");
    const view = h("div");
    const show = (entry) => view.replaceChildren(h("div.bubble.me", entry.input?.messages?.at(-1)?.content || entry.input?.prompt || ""), h("div.bubble.ai", md(entry.result?.text || entry.error || "")));
    const act = j.archived_at
      ? h("button.btn.ghost.sm", { onclick: async (e) => { e.currentTarget.disabled = true;
          try { const rid = await rpc("nx_ai_restore", { p_job: j.id }); view.replaceChildren(h("span.faint", "Wird aus dem Tresor geladen …"));
            const r = await follow(rid, () => {}); if (j_ok(r)) show(r.result.entry); else view.replaceChildren(h("div.banner.bad", r.error || "Nicht verfügbar"));
          } catch (er) { toastErr(er); } } }, "Aus Tresor laden")
      : (j.result ? h("button.btn.ghost.sm", { onclick: () => show(j) }, "Ansehen") : null);
    return h("div", h("div.ki-row", h("div.t", h("strong", j.model || j.kind), " · ", q), h("div.row", { style: { gap: "6px" } }, badge(j.status), h("span.faint", fmtAgo(j.created_at)), act)), view);
  }));
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") start(); });
start().catch(renderError);
