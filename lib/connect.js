// Verbinden-Assistent: Schlüssel (oder ganzen Text) einfügen → Dienst wird erkannt, geprüft, verschlüsselt gespeichert und importiert.
import { sb, q, nx, rpc } from "./api.js";
import { h, icon, modal, toast, toastErr, fmtAgo, confirmDialog, empty } from "./ui.js";

export const PROVIDERS = [
  ["netlify", "Netlify", "Websites & Deploys", "https://app.netlify.com/user/applications#personal-access-tokens", "nfp_…"],
  ["github", "GitHub", "Repositories", "https://github.com/settings/personal-access-tokens/new", "ghp_… / github_pat_…"],
  ["vercel", "Vercel", "Websites & Deploys", "https://vercel.com/account/settings/tokens", "Token"],
  ["supabase", "Supabase", "Datenbanken", "https://supabase.com/dashboard/account/tokens", "sbp_…"],
  ["eventfrog", "Eventfrog", "Events & Tickets", "https://eventfrog.de/de/help/organizer/settings/api/api-keys.html", "Organizer-Key (Lesen)"],
  ["groq", "Groq", "Eigene KI (ohne Limit)", "https://console.groq.com/keys", "gsk_…"],
  ["gemini", "Google Gemini", "Eigene KI (ohne Limit)", "https://aistudio.google.com/apikey", "AIza…"],
  ["openai", "OpenAI", "Eigene KI (ohne Limit)", "https://platform.openai.com/api-keys", "sk-…"],
  ["anthropic", "Anthropic Claude", "Modelle / Verbrauch", "https://console.anthropic.com/settings/keys", "sk-ant-…"],
  ["custom", "Anderer Dienst", "Eigener Schlüssel", "", "beliebiger Schlüssel"],
];
export const PL = Object.fromEntries(PROVIDERS.map((p) => [p[0], p]));

export function connectDialog(onDone) {
  const ta = h("textarea.input", { rows: 3, placeholder: "API-Schlüssel hier einfügen – oder einfach einen Text, in dem der Schlüssel steht.", autocomplete: "off", spellcheck: false, style: { fontFamily: "var(--mono, monospace)" } });
  const nameIn = h("input.input", { placeholder: "Name (z. B. „Stripe“) – optional", maxLength: 80, style: { width: "220px" } });
  const manual = h("select.input", { style: { width: "auto" } }, h("option", { value: "" }, "Automatisch erkennen"), PROVIDERS.map(([k, n]) => h("option", { value: k }, n)));
  const out = h("div.stack");
  const detectBtn = h("button.btn", { onclick: detect }, icon("search"), "Erkennen & prüfen");
  // iPad/Handy: Einfügen per Knopf statt langem Drücken
  const pasteBtn = navigator.clipboard?.readText ? h("button.btn", { type: "button", onclick: async () => {
    try { const t = (await navigator.clipboard.readText()).trim(); if (!t) return toast("Zwischenablage ist leer", "err"); ta.value = t; detect(); }
    catch { toast("Einfügen nicht erlaubt – bitte lange ins Feld tippen und „Einfügen“ wählen.", "err", 6000); }
  } }, icon("upload"), "Einfügen") : null;
  const goBtn = h("button.btn.primary", { onclick: go }, icon("link"), "Verbinden & importieren");
  async function detect() {
    if (!ta.value.trim()) return toast("Bitte Schlüssel einfügen", "err");
    detectBtn.disabled = true; out.replaceChildren(h("div.spinner"));
    try {
      const r = await nx("detect", { text: ta.value });
      out.replaceChildren(...(r.found?.length ? r.found.map((f) => h("div.list-item",
        h("span.dot", { class: f.valid ? "ok" : "bad" }), h("div.li-main", h("div.li-title", `${f.label} ${f.hint}`), h("div.li-sub", f.provider === "custom" ? "Unbekannter Schlüssel – wird ohne Prüfung verschlüsselt gespeichert" : f.valid ? `gültig · ${f.account}` : f.error)))) : [h("div.na-note", icon("info"), h("div", isTok() ? "Diesen Dienst kennt Nexus nicht automatisch. „Verbinden & importieren“ speichert ihn trotzdem verschlüsselt als eigenen Schlüssel – gib oben einen Namen ein (z. B. „Stripe“)." : r.hint))]));
    } catch (e) { out.replaceChildren(h("div.login-err", e.message)); } finally { detectBtn.disabled = false; }
  }
  // Jeder beliebige Schlüssel: Nexus kennt den Dienst nicht → verschlüsselt speichern (ohne automatischen Abruf)
  const GUESS = [[/^hf_/, "Hugging Face"], [/^r8_/, "Replicate"], [/^sk-or-/, "OpenRouter"], [/^(sk|rk)_(live|test)_/, "Stripe"], [/^xox[bp]-/, "Slack"], [/^glpat-/, "GitLab"], [/^pplx-/, "Perplexity"], [/^dop_v1_/, "DigitalOcean"], [/^SG\./, "SendGrid"], [/^re_/, "Resend"]];
  const isTok = () => /^\S{8,4000}$/.test(ta.value.trim());
  async function saveCustom() {
    const key = ta.value.trim(), label = nameIn.value.trim() || GUESS.find(([r]) => r.test(key))?.[1] || "Eigener Schlüssel";
    await rpc("nx_conn_add_custom", { p_label: label, p_secret: key, p_note: null });
    ta.value = "";
    out.replaceChildren(h("div.list-item", h("span.dot.ok"), h("div.li-main", h("div.li-title", `${label} gespeichert …${key.slice(-4)}`), h("div.li-sub", "Verschlüsselt im Vault. Nexus kennt diesen Dienst nicht, deshalb kein automatischer Abruf – die KI und eigene Module können ihn nutzen."))));
    toast("Schlüssel gespeichert"); onDone?.();
  }
  async function go() {
    if (!ta.value.trim()) return toast("Bitte Schlüssel einfügen", "err");
    if (manual.value === "custom") { if (!isTok()) return toast("Für einen eigenen Schlüssel nur den Schlüssel selbst einfügen (ohne Text)", "err"); goBtn.disabled = true; try { await saveCustom(); } catch (e) { out.replaceChildren(h("div.login-err", e.message)); } finally { goBtn.disabled = false; } return; }
    goBtn.disabled = true; out.replaceChildren(h("div.row", h("div.spinner"), h("span.faint", "Prüfe und importiere …")));
    try {
      const r = await nx("connect", { text: ta.value, provider: manual.value || undefined, label: nameIn.value.trim() || undefined });
      ta.value = "";
      out.replaceChildren(...r.results.map((x) => h("div.list-item", h("span.dot", { class: x.ok && !x.error ? "ok" : "bad" }),
        h("div.li-main", h("div.li-title", x.ok ? `${x.label} verbunden${x.duplicate ? " (war schon verbunden – aktualisiert)" : ""}` : `Nicht verbunden ${x.hint ?? ""}`),
          h("div.li-sub", x.ok ? [x.account, x.items !== undefined ? `${x.items} Einträge importiert` : null, x.error ? `Import: ${x.error}` : null].filter(Boolean).join(" · ") : x.error)))));
      if (r.results.some((x) => x.ok)) { toast("Verbunden"); onDone?.(); }
    } catch (e) {
      if (isTok() && /Kein Schlüssel erkannt|Unbekannter Anbieter/i.test(e.message)) { try { await saveCustom(); } catch (e2) { out.replaceChildren(h("div.login-err", e2.message)); } }
      else out.replaceChildren(h("div.login-err", e.message));
    } finally { goBtn.disabled = false; }
  }
  modal("Dienst verbinden", h("div.stack",
    h("div.faint", { style: { fontSize: "13px" } }, "Füge einen API-Schlüssel ein. Der Dienst wird automatisch erkannt und geprüft, danach erscheinen alle Websites, Repositories, Events oder KI-Zugänge in deiner Übersicht – und werden stündlich aktualisiert."),
    h("div.na-note", icon("key"), h("div", "Beliebig viele Schlüssel – auch mehrere vom selben Anbieter (z. B. drei Gemini-Konten). Die KI wechselt automatisch zum nächsten Schlüssel, wenn einer sein Limit erreicht.")),
    ta, h("div.row.wrap", { style: { gap: "8px" } }, pasteBtn, nameIn, manual, detectBtn, goBtn), out,
    ownProgram(onDone),
    h("div.na-note", icon("lock"), h("div", "Schlüssel werden verschlüsselt auf dem Server gespeichert (Supabase Vault), nie im Browser angezeigt und nur zum Lesen deiner Daten verwendet. Du kannst jede Verbindung jederzeit trennen – dann wird der Schlüssel gelöscht.")),
    h("div", h("div.k.faint", { style: { fontSize: "12px", margin: "6px 0" } }, "Wo bekomme ich einen Schlüssel?"),
      h("div.prov-grid", PROVIDERS.filter(([k]) => k !== "custom").map(([, n, what, url, fmt]) => h("a.prov", { href: url, target: "_blank", rel: "noopener noreferrer" }, h("strong", n), h("span", what), h("small", fmt)))))), { wide: true });
}

// Eigenes Programm / beliebiger Dienst (z. B. Creator Studio): Name + Schlüssel, optional eine Status-URL zum stündlichen Prüfen
function ownProgram(onDone) {
  const name = h("input.input", { placeholder: "Name, z. B. „Creator Studio“", maxLength: 80 });
  const key = h("input.input", { type: "password", placeholder: "Schlüssel / Token", autocomplete: "off", spellcheck: false });
  const ep = h("input.input", { type: "url", placeholder: "Status-URL (optional) – https://…", maxLength: 300 });
  const hdr = h("select.input", { style: { width: "auto" } }, [["bearer", "Authorization: Bearer"], ["x-api-key", "x-api-key"], ["apikey", "apikey"]].map(([v, t]) => h("option", { value: v }, t)));
  const msg = h("div");
  const save = h("button.btn.primary", { type: "button", onclick: async () => {
    if (!name.value.trim() || !key.value.trim()) return toast("Name und Schlüssel eintragen", "err");
    save.disabled = true;
    try {
      const args = { p_label: name.value.trim(), p_secret: key.value.trim(), p_note: null };
      if (ep.value.trim()) Object.assign(args, { p_endpoint: ep.value.trim(), p_header: hdr.value });
      await rpc("nx_conn_add_custom", args);
      msg.replaceChildren(h("div.list-item", h("span.dot.ok"), h("div.li-main", h("div.li-title", `${name.value.trim()} gespeichert`), h("div.li-sub", ep.value.trim() ? "Verschlüsselt im Vault · Nexus ruft die Status-URL stündlich mit dem Schlüssel auf und zeigt, ob sie antwortet." : "Verschlüsselt im Vault · ohne Status-URL kein automatischer Abruf."))));
      key.value = ""; toast("Gespeichert"); onDone?.();
    } catch (e) { msg.replaceChildren(h("div.login-err", /function|schema cache/i.test(e.message) && ep.value.trim() ? "Status-URL wird gerade eingerichtet – ohne Status-URL speichern geht schon." : e.message)); }
    save.disabled = false;
  } }, icon("lock"), "Speichern");
  return h("details.evw-group", h("summary", h("b", "Eigenes Programm oder beliebiger Dienst"), h("span.faint", " – z. B. Creator Studio, eigene API, Stripe …")),
    h("div.stack", { style: { gap: "8px", paddingBottom: "8px" } },
      h("div.grid.g-2", name, key), h("div.row.wrap", { style: { gap: "8px" } }, ep, hdr, save),
      h("div.faint", { style: { fontSize: "12px" } }, "Jeder Schlüssel geht – auch von eigenen Programmen. Er wird verschlüsselt gespeichert und nie wieder angezeigt. Mit Status-URL prüft Nexus jede Stunde, ob dein Dienst antwortet (z. B. /health deines Programms)."), msg));
}

// Liste der eigenen Verbindungen (RLS: nur eigene Zeilen; Schlüssel selbst sind nie lesbar)
export async function connectionsList(onChange) {
  const rows = await q(sb.from("cc_connections").select("id,provider,label,account,hint,status,last_sync,last_error,meta,created_at").order("created_at"));
  if (!rows.length) return empty("link", "Noch nichts verbunden", "Füge einen API-Schlüssel ein – der Rest passiert automatisch.", h("button.btn.primary", { onclick: () => connectDialog(onChange) }, icon("plus"), "Verbinden"));
  const have = new Set(rows.filter((c) => c.status !== "error").map((c) => c.provider));
  const ideas = [...rows.filter((c) => c.status !== "error" && USE[c.provider]).map((c) => [PL[c.provider]?.[1] ?? c.provider, USE[c.provider]]),
    ...SUGGEST.filter(([p, need]) => !have.has(p) && (!need || need.some((x) => have.has(x))) && !(p === "groq" && ["gemini", "openai"].some((x) => have.has(x)))).map(([p, , t]) => [`Tipp: ${PL[p][1]} verbinden`, t])].slice(0, 6);
  // Mehrere KI-Schlüssel je Anbieter: kurz zeigen, dass Nexus zwischen ihnen wechselt
  const aiCount = rows.filter((c) => ["gemini", "groq", "openai", "nvidia"].includes(c.provider) && c.status !== "error").reduce((m, c) => ((m[c.provider] = (m[c.provider] || 0) + 1), m), {});
  const aiNote = Object.keys(aiCount).length ? h("div.na-note", icon("sparkles"), h("div", `Eigene KI-Schlüssel: ${Object.entries(aiCount).map(([p, n]) => `${n}× ${PL[p]?.[1] ?? p}`).join(", ")}. `,
    Object.values(aiCount).reduce((a, b) => a + b, 0) > 1 ? "Nexus verteilt die Anfragen und nimmt automatisch den nächsten Schlüssel, wenn einer am Limit ist." : "Noch ein Schlüssel (z. B. von einem zweiten Konto) = doppelt so viel Spielraum – einfach über „Verbinden“ hinzufügen.")) : null;
  return h("div.stack", aiNote, h("div.list", rows.map((c) => h("div.list-item", { style: { flexWrap: "wrap" } },
    h("span.dot", { class: c.status === "connected" ? "ok" : c.status === "error" ? "bad" : "idle" }),
    h("div.li-main", h("div.li-title", c.provider === "custom" ? (c.label || "Eigener Schlüssel") : `${PL[c.provider]?.[1] ?? c.provider} · ${c.account || c.label}`),
      h("div.li-sub", [PL[c.provider]?.[2], `Schlüssel ${c.hint}`, c.meta?.items !== undefined ? `${c.meta.items} Einträge` : null, c.last_sync ? `abgerufen ${fmtAgo(c.last_sync)}` : "noch nicht abgerufen", c.last_error].filter(Boolean).join(" · "))),
    h("button.btn.sm", { onclick: async (e) => { e.currentTarget.disabled = true; try { const r = await nx("sync", { connection_id: c.id }); const x = r.results[0]; x?.error ? toast(x.error, "err") : toast(`${x?.items ?? 0} Einträge aktualisiert`); onChange?.(); } catch (er) { toastErr(er); } } }, icon("refresh"), "Abrufen"),
    h("button.icon-btn", { title: "Trennen", "aria-label": "Verbindung trennen", onclick: async () => {
      if (!(await confirmDialog("Verbindung trennen?", "Der gespeicherte Schlüssel wird gelöscht. Importierte Projekte bleiben erhalten, werden aber nicht mehr aktualisiert.", { ok: "Trennen" }))) return;
      try { await q(sb.from("cc_connections").delete().eq("id", c.id)); toast("Getrennt – Schlüssel gelöscht"); onChange?.(); } catch (e) { toastErr(e); }
    } }, icon("x")),
    c.status === "error" ? h("div.conn-fix", "Schlüssel abgelaufen oder ohne Leserechte? ", h("a", { href: PL[c.provider]?.[3], target: "_blank", rel: "noopener noreferrer" }, "Neuen Schlüssel holen"), " und hier ",
      h("button.linklike", { onclick: () => connectDialog(onChange) }, "neu einfügen"), " – die alte Verbindung danach trennen.") : null))),
    ideas.length ? h("section.card", h("div.card-head", h("h3", "Das kannst du damit machen")), h("div.card-body.list", ideas.map(([t, d]) => h("div.list-item", icon("sparkles"), h("div.li-main", h("div.li-title", t), h("div.li-sub", { style: { whiteSpace: "normal" } }, d)))))) : null);
}

// Was eine Verbindung im Nexus bringt – und welche Verbindung als Nächstes sinnvoll ist
const USE = {
  netlify: "Live-Besucher, Erreichbarkeit, Deploys und „Neu deployen“ unter Websites; Website-Baukasten-Seiten lassen sich als HTML zu Netlify hochladen.",
  github: "Repos mit letzter Änderung und offenen Issues; die KI kennt deine Projekte und hilft bei README, Releases und Fehlern.",
  vercel: "Deploy-Status deiner Vercel-Projekte, Ausfälle kommen als Push aufs Handy.",
  supabase: "Status deiner Datenbanken (aktiv/pausiert) – Hinweis, bevor ein kostenloses Projekt pausiert.",
  eventfrog: "Ticketverkäufe live (alle 10 Min.), Ticket-Push aufs Handy, Live-Ticket-Link zum Teilen, Einnahmen im Event.",
  groq: "KI ohne Tageslimit – schnelle Modelle (Llama, GPT-OSS) im Chat und im KI-Studio.",
  gemini: "KI ohne Tageslimit inkl. Websuche und Gemini Pro – im KI-Studio unter KI-Einstellungen wählbar.",
  openai: "KI ohne Tageslimit mit GPT-Modellen.",
  anthropic: "Claude-Modelle bzw. Token-Verbrauch der letzten 30 Tage.",
};
// [Anbieter, nur vorschlagen wenn einer davon verbunden ist (oder immer), Text]
const SUGGEST = [
  ["groq", null, "Kostenloser Groq-Schlüssel = KI ohne 30-Fragen-Limit. Dauert 1 Minute auf console.groq.com/keys."],
  ["netlify", ["github"], "Deine Repos laufen auf Netlify? Dann siehst du Besucher und Ausfälle direkt hier."],
  ["eventfrog", null, "Verkaufst du Tickets über Eventfrog? Dann laufen Verkäufe und Einnahmen automatisch ein."],
];
