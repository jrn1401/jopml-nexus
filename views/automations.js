// #/automationen – Zeitpläne, die dich erinnern oder Aufgaben anlegen (Tabelle nx_automations, Cron alle 5 Minuten).
// Erlaubt sind nur zwei Aktionen für dich selbst: Benachrichtigung und Aufgabe. Keine Webhooks, keine Befehle.
import { sb, rpc } from "../lib/api.js";
import { h, icon, toast, toastErr, formModal, confirmDialog, empty, naNote, fmtDateTime } from "../lib/ui.js";
import { describeTrigger, problem, fromForm, TEMPLATES, ACTIONS, WEEKDAYS } from "../lib/automations.js";

const missing = (e) => /nx_automations|does not exist|schema cache|PGRST205|42P01/i.test(e?.message || e?.code || "");

export default async function automationsView() {
  const list = h("div");
  let live = true;

  const load = async () => {
    const { data, error } = await sb.from("nx_automations").select("id,name,trigger,actions,enabled,next_run,last_run,last_status").order("created_at");
    if (error) { if (missing(error)) { live = false; return []; } throw error; }
    return data || [];
  };

  const edit = (row) => {
    const t = row?.trigger || { type: "daily", at: "08:00" };
    const a = row?.actions?.[0] || { type: "notify", title: "" };
    formModal(row?.id ? "Automatisierung bearbeiten" : "Neue Automatisierung", [
      { name: "name", label: "Name", value: row?.name || "", required: true, max: 80, full: true },
      { name: "type", label: "Wann?", type: "select", value: t.type, options: [["daily", "Täglich"], ["weekly", "Wöchentlich"], ["interval", "Alle X Minuten"], ["manual", "Nur von Hand"]], half: true },
      { name: "at", label: "Uhrzeit (HH:MM)", value: t.at || "08:00", half: true, hint: "Für täglich und wöchentlich" },
      { name: "weekday", label: "Wochentag", type: "select", value: t.weekday || 1, options: WEEKDAYS.map((d, i) => [i + 1, d]), half: true },
      { name: "minutes", label: "Minuten (ab 15)", type: "number", value: t.minutes || 60, min: 15, half: true },
      { name: "action", label: "Was passiert?", type: "select", value: a.type, options: Object.entries(ACTIONS), full: true },
      { name: "title", label: "Titel", value: a.title, required: true, max: 120, full: true },
      { name: "body", label: "Text (optional)", type: "textarea", rows: 2, value: a.body || "", max: 1000, ai: false, full: true },
      { name: "due", label: "Aufgabe fällig in … Tagen (optional)", type: "number", value: a.due_in_days ?? "", min: 0 },
    ], async (v) => {
      const obj = fromForm(v);
      const p = problem(obj.trigger, obj.actions);
      if (p) throw new Error(p);
      const q = row?.id ? sb.from("nx_automations").update(obj).eq("id", row.id) : sb.from("nx_automations").insert(obj);
      const { error } = await q;
      if (error) throw error;
      toast("Gespeichert");
      render();
    });
  };

  const item = (r) => h("div.list-item", { style: { alignItems: "flex-start" } },
    h("div.li-icon", icon(r.enabled ? "zap" : "clock")),
    h("div.li-main",
      h("div.li-title", r.name, " ", h("span.badge", { class: r.enabled ? "b-ok" : "b-idle" }, r.enabled ? "An" : "Aus")),
      h("div.li-sub", `${describeTrigger(r.trigger)} · ${r.actions.map((a) => `${ACTIONS[a.type]}: „${a.title}“`).join(" · ")}`),
      h("div.li-sub", [r.next_run ? `nächster Lauf ${fmtDateTime(r.next_run)}` : null, r.last_run ? `zuletzt ${fmtDateTime(r.last_run)} – ${r.last_status || ""}` : "noch nie gelaufen"].filter(Boolean).join(" · "))),
    h("div.row", { style: { gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" } },
      h("button.btn.sm", { onclick: async () => { try { toast(await rpc("nx_automation_run_now", { p_id: r.id })); render(); } catch (e) { toastErr(e); } } }, icon("play"), "Jetzt"),
      h("button.btn.sm", { onclick: async () => { const { error } = await sb.from("nx_automations").update({ enabled: !r.enabled }).eq("id", r.id); if (error) toastErr(error); else render(); } }, r.enabled ? "Ausschalten" : "Einschalten"),
      h("button.btn.sm", { onclick: () => edit(r) }, icon("edit")),
      h("button.btn.sm.ghost", { "aria-label": "Löschen", onclick: async () => { if (!(await confirmDialog("Löschen?", `„${r.name}“ und ihr Verlauf werden gelöscht.`))) return; const { error } = await sb.from("nx_automations").delete().eq("id", r.id); if (error) toastErr(error); else render(); } }, icon("trash"))));

  async function render() {
    try {
      const rows = await load();
      if (!live) {
        list.replaceChildren(naNote("Automatisierungen sind gebaut, aber die Datenbank-Tabelle ist noch nicht eingespielt. Sobald jrn zustimmt, geht es hier los."),
          h("div.card", h("h3", "Vorlagen (Vorschau)"), TEMPLATES.map((t) => h("div.li-sub", `${t.name} – ${describeTrigger(t.trigger)}`))));
        return;
      }
      list.replaceChildren(
        rows.length ? h("div", rows.map(item)) : empty("zap", "Noch keine Automatisierung", "Starte mit einer Vorlage oder lege eine eigene an."),
        h("div.card", h("h3", "Vorlagen"), h("div.row", { style: { flexWrap: "wrap", gap: "6px" } },
          TEMPLATES.map((t) => h("button.btn.sm", { onclick: () => edit({ ...t, id: null }) }, icon("plus"), t.name)))));
    } catch (e) { list.replaceChildren(empty("alert", "Konnte nicht geladen werden", e.message)); }
  }
  await render();
  return h("div",
    h("div.page-head", h("div", h("h1", "Automatisierungen"), h("p", "Wiederkehrendes abgeben: Nexus erinnert dich oder legt Aufgaben an.")),
      h("div.actions", h("button.btn.primary", { onclick: () => (live ? edit(null) : toast("Noch nicht eingespielt", "err")) }, icon("plus"), "Neu"))),
    list,
    h("p.muted", "Makros auf dem PC (Programme starten, Tasten) laufen im JOPML-Launcher mit festen Befehlen – nie Befehle aus KI-Texten."));
}
