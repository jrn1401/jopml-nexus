// KI-Assistent (für Admin und alle Nutzer, über nx-api/ai):
// • nutzt gelerntes Wissen, recherchiert bei Unbekanntem im Web und lernt die Lösung
// • 👍 „Hat geholfen“ → wird als bestätigte Lösung gelernt · 👎 „Nicht gelöst“ → neue Recherche im Web
// • API-Schlüssel im Chat werden automatisch erkannt, verbunden und aus dem Verlauf entfernt
// • kann auf Wunsch handeln: alle Verbindungen abrufen, Projekt anlegen, sich etwas merken
import { sb, q, nx, rpc, local, aiModel } from "./api.js";
import { micButton, speak, canSpeak } from "./voice.js";
import { h, icon, md, copyText, errMsg, toast, toastErr, confirmDialog, fmtAgo, modal, empty } from "./ui.js";

const KEYISH = /\b(nfp_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sbp_[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,})\b/g;
// Schnellwahl des KI-Modells (ausführlich: KI-Studio › KI-Einstellungen)
const MODEL_OPTS = [["auto", "Auto"], ["gemini:gemini-flash-lite-latest", "Gemini Lite"], ["gemini:gemini-flash-latest", "Gemini Flash"], ["groq:llama-3.3-70b-versatile", "Llama 70B"], ["groq:openai/gpt-oss-120b", "GPT-OSS 120B"]];
const scrub = (t) => String(t).replace(KEYISH, (m) => `[Schlüssel …${m.slice(-4)}]`);
// Live-Stand für den Admin: was gerade wichtig ist und welche Aufgaben offen sind – wird jeder Frage als Kontext vorangestellt
let liveCache = null, liveAt = 0;
async function liveContext() {
  if (liveCache && Date.now() - liveAt < 60_000) return liveCache;
  try {
    const [next, tasks] = await Promise.all([rpc("cc_next_up"), rpc("cc_tasks_all")]);
    const open = (tasks || []).filter((t) => !t.done);
    const d = (x) => new Date(x).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });
    liveCache = [`[Live-Stand aus dem Nexus, ${new Date().toLocaleString("de-DE")} – nur als Kontext, nicht beantworten]`,
      "JETZT WICHTIG:", ...(next || []).slice(0, 12).map((x) => `- ${x.title}${x.sub ? ` (${x.sub})` : ""}`),
      `OFFENE AUFGABEN (${open.length}):`, ...open.slice(0, 30).map((t) => `- ${t.title.slice(0, 110)}${t.due ? ` · fällig ${d(t.due)}` : ""}${t.context ? ` · ${t.context.slice(0, 50)}` : ""}`),
      "NEUE BEREICHE: Aufgaben (#/tasks, Kalender-Abo), Event › Abrechnung/Abendkasse/Schichten/Posting-Plan/Kommentare, Marketing-Links (#/links), Sicherheit & Push (#/security, App ntfy), Geräte-Cloud & Hosting (#/servers, #/hosting), Handbuch (#/help), Sync-Zentrale mit „Doppelungen zusammenführen“ und Projekt › Einstellungen › „Aufräumen“."].join("\n").slice(0, 2900);
    liveAt = Date.now();
  } catch { liveCache = null; }
  return liveCache;
}
const SRC = { web: "aus Web-Recherche", feedback: "von dir bestätigt", user: "von dir gemerkt", ai: "von der KI gelernt" };

// focus = { type: "project"|"event"|"atlas", id, name } → die KI ist auf dieses Projekt/Event/Thema spezialisiert
const FOCUS_SUG = {
  project: ["Worum geht es in diesem Projekt?", "Was ist hier noch offen?", "Was sollte ich als Nächstes tun?", "Fasse die Module zusammen", "Welche Risiken siehst du?"],
  event: ["Wie steht das Event gerade?", "Was ist noch offen bis zum Event?", "Lohnt sich das finanziell?", "Erstelle einen Ablaufplan", "Was fehlt für den Jugendschutz?"],
  atlas: ["Erkläre mir das erste Kapitel einfach", "Gib mir 3 Übungsaufgaben ohne Lösung", "Was kommt in der Klausur dran?", "Wo bin ich noch unsicher?", "Mach mir einen Lernplan bis zur Klausur"],
};
const FOCUS_LABEL = { project: "Projekt", event: "Event", atlas: "Lernatlas" };
export function openAiDrawer({ prefill = "", projectId = null, focus = null, admin = false, storeKey = "ws:chat", suggestions, onAction, autoSend = false } = {}) {
  if (!focus && projectId) focus = { type: "project", id: projectId };
  document.querySelector(".drawer.assistant")?.remove();
  let history = local.get(storeKey, []).map((m) => ({ ...m, text: scrub(m.text) }));
  const log = h("div.chat");
  const info = h("p.faint", { style: { fontSize: "12.5px", margin: "0 0 10px" } }, focus
    ? `Ich bin auf ${focus.type === "atlas" ? "diesen Lernatlas" : `dieses ${FOCUS_LABEL[focus.type] || "Projekt"}`} spezialisiert und kenne ${focus.type === "event" ? "Kalkulation, Aufgaben, Ablauf, Kosten und Tickets" : focus.type === "atlas" ? "alle Kapitel, Aufgaben und deinen Lernstand" : "Module, Aufgaben, Dateien, Events und Aktivitäten"}. Frag einfach – auch „Wo bin ich?“.`
    : "Ich kenne deine Projekte und Verbindungen, lerne aus gelösten Problemen und recherchiere im Web, wenn ich etwas nicht weiß. Du kannst mir auch einfach einen API-Schlüssel schicken – ich verbinde ihn.");
  const inp = h("textarea.input", { rows: 2, placeholder: "Frage, Problem oder API-Schlüssel … (Enter = senden)", maxlength: 3000, style: { minHeight: "58px" } });
  const SUG = suggestions || (focus ? FOCUS_SUG[focus.type] || FOCUS_SUG.project : admin
    ? ["Was ist als Nächstes wichtig?", "Wie läuft der Ticketverkauf?", "Welche Aufgaben sind überfällig?", "Wie verbinde ich einen Raspberry Pi?", "Wie richte ich Push aufs Handy ein?", "Gibt es doppelte Projekte?"]
    : ["Fasse meine Projekte zusammen", "Welche meiner Websites haben Probleme?", "Wie verbinde ich GitHub?", "Mein Netlify-Deploy schlägt fehl – was tun?"]);
  const chips = h("div.chips");
  const body = h("div.drawer-body", info, log, chips);

  const save = () => { history = history.slice(-40); local.set(storeKey, history); };
  const prevUser = (i) => { for (let j = i - 1; j >= 0; j--) if (history[j].role === "user") return history[j].text; return ""; };
  function bubble(m, i) {
    const b = h("div.bubble", { class: m.role === "user" ? "me" : "ai" }, m.role === "user" ? m.text : [md(m.text), canSpeak() ? h("button.linklike", { style: { fontSize: "12px", textDecoration: "none" }, "aria-label": "Vorlesen", onclick: () => speak(m.text) }, "🔊 vorlesen") : null]);
    if (m.error) { b.style.color = "var(--bad)"; return b; }
    if (m.role !== "assistant") return b;
    if (m.actions?.length) b.prepend(h("div.ai-actions", m.actions.map((a) => h("span.badge", { class: a.ok ? "b-ok" : "b-bad" },
      a.type === "connect" ? (a.ok ? `${a.label} verbunden${a.items !== undefined ? ` · ${a.items} importiert` : ""}` : `Nicht verbunden: ${a.error}`) : (a.text || a.error || a.type)))));
    if (m.sources?.length) b.append(h("div.ai-sources", h("span.faint", "Quellen: "), m.sources.map((s, k) => h("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, s.title || `Quelle ${k + 1}`))));
    const meta = h("div.bubble-meta",
      m.model ? h("span", m.model) : null,
      m.researched ? h("span.tag", icon("globe"), "Web-Recherche") : null,
      m.learned ? h("span.tag", icon("sparkles"), "gelernt") : null,
      m.memory ? h("span.tag", `${m.memory} Wissen genutzt`) : null,
      m.legal ? h("a.tag", { href: "#/recht", title: "Gesetze, Musterbriefe und Fristen" }, icon("book"), "Recht & Formulare") : null,
      h("span.spacer"),
      m.feedback ? h("span.faint", m.feedback === "up" ? "Danke – gemerkt" : "Neu recherchiert") : [
        h("button.icon-btn.sm", { title: "Hat geholfen – merken", "aria-label": "Hat geholfen", onclick: () => feedback(i, true) }, icon("thumbUp")),
        h("button.icon-btn.sm", { title: "Nicht gelöst – im Web recherchieren", "aria-label": "Nicht gelöst, neu recherchieren", onclick: () => feedback(i, false) }, icon("thumbDown"))],
      h("button.icon-btn.sm", { title: "Kopieren", "aria-label": "Antwort kopieren", onclick: () => copyText(m.text) }, icon("copy")));
    b.append(meta);
    return b;
  }
  function redraw() {
    log.replaceChildren(...history.map(bubble));
    chips.replaceChildren(...(history.length ? [] : SUG.map((t) => h("button.chip", { onclick: () => { inp.value = t; send(); } }, t))));
    body.scrollTop = body.scrollHeight;
  }
  async function ask(question, extra = {}) {
    let prior = history.filter((m) => !m.error).slice(-8).map(({ role, text }) => ({ role, text }));
    if (admin && !focus) { const lc = await liveContext(); if (lc) prior = [{ role: "user", text: lc }, { role: "assistant", text: "Danke, ich berücksichtige den Live-Stand." }, ...prior]; }
    const wait = h("div.bubble.ai", h("div.row", h("div.spinner", { style: { width: "16px", height: "16px" } }), h("span.faint", extra.research ? "recherchiere im Web …" : "denkt nach …")));
    log.append(wait); body.scrollTop = body.scrollHeight;
    try {
      const r = await nx("ai", { question, history: prior, ...(focus ? { context: { type: focus.type, id: focus.id }, project_id: focus.type === "project" ? focus.id : null } : {}), ...extra });
      if (r.focus?.name && focus && !focus.name) { focus.name = r.focus.name; focusChip.lastChild.textContent = r.focus.name; }
      if (r.question_redacted) { for (let j = history.length - 1; j >= 0; j--) if (history[j].role === "user") { history[j].text = r.question_redacted; break; } }
      history.push({ role: "assistant", text: r.answer, model: `${r.provider} · ${r.model}${r.own_key ? " · eigener Schlüssel" : ""}${r.auto ? ` · Auto: ${r.auto}` : ""}`, legal: !!r.legal, sources: r.sources, researched: r.researched,
        learned: r.learned, memory: r.memory_used, actions: r.actions?.filter(Boolean) });
      if (r.remaining !== null && r.remaining !== undefined) info.textContent = `Noch ${r.remaining} kostenlose Fragen heute. Mit eigenem KI-Schlüssel (einfach hier einfügen) ohne Limit.`;
      if (r.actions?.some((a) => a?.ok)) onAction?.();
    } catch (e) { history.push({ role: "assistant", text: errMsg(e), error: true }); }
    save(); redraw();
  }
  async function send() {
    const raw = inp.value.trim(); if (!raw || sendBtn.disabled) return;
    inp.value = ""; sendBtn.disabled = true;
    history.push({ role: "user", text: scrub(raw) }); redraw();   // Schlüssel nie im Browser-Verlauf speichern
    await ask(raw);
    sendBtn.disabled = false; inp.focus();
  }
  async function feedback(i, up) {
    const m = history[i]; const question = prevUser(i);
    m.feedback = up ? "up" : "down"; save(); redraw();
    if (up) { try { const r = await nx("ai_feedback", { question, answer: m.text, helpful: true, sources: m.sources }); if (r.learned) toast("Gelernt – hilft beim nächsten Mal sofort"); } catch (e) { toastErr(e); } return; }
    sendBtn.disabled = true;
    await ask(question, { research: true, previous_answer: m.text });
    sendBtn.disabled = false;
  }
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  const sendBtn = h("button.btn.primary", { onclick: send, "aria-label": "Senden", style: { height: "58px" } }, icon("send"));
  const focusChip = h("span.ai-focus", { title: focus ? `Die KI beantwortet Fragen zu: ${focus.name || ""}` : "" }, h("span.faint", `${FOCUS_LABEL[focus?.type] || ""}:`), h("b", focus?.name || "…"));
  const dr = h("aside.drawer.assistant", { role: "dialog", "aria-label": focus ? `KI-Assistent für ${focus.name || FOCUS_LABEL[focus.type]}` : "KI-Assistent" },
    h("div.modal-head", h("div", { style: { minWidth: 0 } }, h("h3.row", icon("bot"), focus ? "KI für dieses " + (focus.type === "atlas" ? "Thema" : FOCUS_LABEL[focus.type] || "Projekt") : "KI-Assistent"), focus ? focusChip : null), h("div.row",
      h("select.input.sm.model-pick", { title: "KI-Modell", "aria-label": "KI-Modell wählen", onchange: (e) => { try { localStorage.setItem("cc:ai:model", JSON.stringify(e.target.value)); } catch { /* privat */ } toast(`Modell: ${e.target.selectedOptions[0].textContent}`); } },
        MODEL_OPTS.map(([v, t]) => h("option", { value: v, selected: aiModel() === v }, t))),
      h("button.icon-btn", { title: "Gelerntes Wissen", "aria-label": "Gelerntes Wissen", onclick: () => memoryDialog({ admin }) }, icon("sparkles")),
      h("button.icon-btn", { title: "Neues Gespräch", "aria-label": "Verlauf leeren", onclick: () => { history = []; save(); redraw(); } }, icon("refresh")),
      h("button.icon-btn", { onclick: () => dr.remove(), "aria-label": "Schließen" }, icon("x")))),
    body, h("div", { style: { padding: "12px 20px calc(16px + env(safe-area-inset-bottom))", borderTop: "1px solid var(--line)", display: "flex", gap: "8px", alignItems: "flex-end" } }, inp, micButton(h, inp, "btn"), sendBtn));
  document.body.append(dr); redraw(); inp.value = prefill; inp.focus();
  if (autoSend && prefill) send();
  const esc = (e) => { if (e.key === "Escape" && !document.querySelector(".overlay")) { dr.remove(); document.removeEventListener("keydown", esc); } };
  document.addEventListener("keydown", esc);
}

// Gelerntes Wissen ansehen, selbst ergänzen, löschen (Admin: für alle Nutzer freigeben)
export async function memoryDialog({ admin = false } = {}) {
  const list = h("div.list");
  const prob = h("input.input", { placeholder: "Problem / Frage (z. B. „Netlify-Build: npm ERR! code ERESOLVE“)", maxlength: 500 });
  const sol = h("textarea.input", { rows: 3, placeholder: "Lösung", maxlength: 6000 });
  const { data: { session } } = await sb.auth.getSession();
  const uid = session?.user?.id;
  async function draw() {
    const rows = await q(sb.from("nx_ai_memory").select("id,owner_id,problem,solution,source,sources,global,uses,helpful,updated_at").order("updated_at", { ascending: false }).limit(200));
    list.replaceChildren(...(rows.length ? rows.map((m) => h("details.mem",
      h("summary", h("div.li-main", h("div.li-title", m.problem), h("div.li-sub", [SRC[m.source] ?? m.source, m.global ? "für alle" : null, m.uses ? `${m.uses}× genutzt` : null, m.helpful ? `${m.helpful}× hilfreich` : null, fmtAgo(m.updated_at)].filter(Boolean).join(" · ")))),
      h("div.mem-body", md(m.solution),
        m.sources?.length ? h("div.ai-sources", m.sources.map((s, k) => h("a", { href: s.url, target: "_blank", rel: "noopener noreferrer" }, s.title || `Quelle ${k + 1}`))) : null,
        m.owner_id === uid ? h("div.row", { style: { gap: "6px", marginTop: "8px" } },
          admin ? h("button.btn.sm", { onclick: async () => { try { await q(sb.from("nx_ai_memory").update({ global: !m.global }).eq("id", m.id)); toast(m.global ? "Nur noch für dich" : "Für alle Nutzer freigegeben"); draw(); } catch (e) { toastErr(e); } } }, icon("users"), m.global ? "Nicht mehr teilen" : "Für alle freigeben") : null,
          h("button.btn.sm.danger", { onclick: async () => { if (!(await confirmDialog("Wissen löschen?", "Die KI vergisst diese Lösung.", { ok: "Löschen" }))) return; try { await q(sb.from("nx_ai_memory").delete().eq("id", m.id)); draw(); } catch (e) { toastErr(e); } } }, "Vergessen")) : null)))
      : [empty("sparkles", "Noch nichts gelernt", "Die KI lernt automatisch aus Web-Recherchen und aus Antworten, die du mit 👍 bestätigst. Du kannst auch selbst Wissen eintragen.")]));
  }
  modal("Gelerntes Wissen der KI", h("div.stack",
    h("p.faint", { style: { margin: 0, fontSize: "13px" } }, "Wird bei passenden Fragen automatisch genutzt. Nur du siehst dein Wissen" + (admin ? " – außer du gibst einen Eintrag für alle frei." : ".")),
    h("div.stack", { style: { gap: "6px" } }, prob, sol, h("button.btn", { onclick: async () => {
      if (prob.value.trim().length < 3 || sol.value.trim().length < 3) return toast("Problem und Lösung eingeben", "err");
      if (KEYISH.test(prob.value + sol.value)) { KEYISH.lastIndex = 0; return toast("Bitte keine Schlüssel ins Wissen schreiben", "err"); }
      try { await q(sb.from("nx_ai_memory").insert({ problem: prob.value.trim(), solution: sol.value.trim(), source: "user", helpful: 1 })); prob.value = ""; sol.value = ""; toast("Gemerkt"); draw(); } catch (e) { toastErr(e); }
    } }, icon("plus"), "Wissen hinzufügen")),
    list), { wide: true });
  await draw();
}
