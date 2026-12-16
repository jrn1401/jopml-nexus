// #/tarife – Tarife & Limits (nur Admin): Tarife anlegen (Basis, Unterstützer, Pro …), Grenzen festlegen
// (-1 = unbegrenzt), Nutzern per E-Mail einen Tarif geben, optional befristet. Bezahlung ist (noch) nicht eingebaut:
// Ein späteres Abo oder eine Spende setzt nur den Tarif. Dazu „Mein Tarif“ für alle Nutzer (myPlanCard).
import { rpc } from "../lib/api.js";
import { h, icon, clear, fmtNum, fmtDate, formModal, confirmDialog, toast, toastErr, meter, naNote } from "../lib/ui.js";

export const LIMITS = [
  ["tasks", "Aufgaben"], ["events", "Events"], ["event_items", "Einträge in Events"], ["sites", "Websites"],
  ["drawings", "Zeichnungen"], ["ki_links", "KI-Links"], ["writes_per_min", "Neue Einträge pro Minute (Flutschutz)"], ["ai_requests", "KI-Anfragen pro Tag"],
  ["school", "Schulthemen"], ["files", "Dateien"], ["storage_mb", "Speicher in MB"], ["links", "Kurzlinks"],
];
const show = (v) => (v === undefined || v === null ? "Standard" : Number(v) < 0 ? "unbegrenzt" : fmtNum(v));

// Für Nutzer: aktueller Tarif mit Verbrauch und den verfügbaren Tarifen
export async function myPlanCard() {
  let p;
  try { p = await rpc("nx_my_plan"); } catch { return null; }
  const rows = [["tasks", "Aufgaben"], ["events", "Events"], ["event_items", "Event-Einträge"], ["sites", "Websites"], ["drawings", "Zeichnungen"]];
  return h("section.card", h("div.card-head", h("h3", "Mein Tarif"), h("span.sub", p.plan.name + (p.until ? ` bis ${fmtDate(p.until)}` : ""))),
    h("div.card-body.stack",
      p.plan.description ? h("p", { style: { margin: 0, fontSize: "13.5px" } }, p.plan.description) : null,
      rows.map(([k, t]) => {
        const lim = p.limits[k], used = p.used[k] ?? 0;
        return h("div", h("div.row", { style: { justifyContent: "space-between", fontSize: "13px" } }, h("span", t), h("span.faint", lim < 0 ? `${fmtNum(used)} · unbegrenzt` : `${fmtNum(used)} von ${fmtNum(lim)}`)),
          lim > 0 ? meter((used / lim) * 100) : null);
      }),
      p.plans.length > 1 ? h("details", h("summary", { style: { cursor: "pointer", fontSize: "13px" } }, "Alle Tarife ansehen"),
        h("div.list", { style: { marginTop: "8px" } }, p.plans.map((x) => h("div.list-item",
          h("div.li-main", h("div.li-title", x.name, " ", x.price_note ? h("span.tag", x.price_note) : null, x.key === p.plan.key ? h("span.tag", "aktuell") : null),
            h("div.li-sub", { style: { whiteSpace: "normal" } }, x.description || LIMITS.filter(([k]) => x.limits[k] !== undefined).map(([k, t]) => `${t}: ${show(x.limits[k])}`).join(" · ")))))),
        h("p.faint", { style: { fontSize: "12.5px" } }, "Einen höheren Tarif vergibt der Admin, z. B. nach einer Spende.")) : null));
}

export default async function plansView() {
  const root = h("div");
  async function load() {
    let d;
    try { d = await rpc("nx_admin_plans"); }
    catch (e) { return clear(root, head(), naNote(`Tarife sind noch nicht freigeschaltet (${e.message}).`, "alert")); }
    const names = Object.fromEntries(d.plans.map((p) => [p.key, p.name]));
    clear(root, head(),
      h("div.grid.g-3", { style: { alignItems: "start", marginBottom: "16px" } }, d.plans.map((p) => h("section.card",
        h("div.card-head", h("h3", p.name), h("span.sub", [p.is_default ? "Standard" : null, p.public ? null : "versteckt", `${p.users} Nutzer`].filter(Boolean).join(" · "))),
        h("div.card-body.stack",
          p.price_note ? h("span.tag", { style: { alignSelf: "start" } }, p.price_note) : null,
          p.description ? h("p", { style: { margin: 0, fontSize: "13px" } }, p.description) : null,
          h("div.list", LIMITS.map(([k, t]) => h("div.list-item", { style: { padding: "4px 0" } }, h("div.li-main", h("div.li-sub", t)), h("strong", show(p.limits[k]))))),
          h("div.row", h("button.btn.sm", { onclick: () => edit(p) }, icon("edit"), "Bearbeiten"),
            p.is_default ? null : h("button.btn.sm.ghost", { onclick: async () => {
              if (!(await confirmDialog("Tarif löschen?", `„${p.name}“ wird entfernt.`, { ok: "Löschen" }))) return;
              try { await rpc("nx_admin_plan_delete", { p_key: p.key }); toast("Gelöscht"); load(); } catch (e) { toastErr(e); }
            } }, "Löschen")))))),
      h("section.card", h("div.card-head", h("h3", "Nutzer mit eigenem Tarif"), h("button.btn.sm.primary", { onclick: () => assign(d.plans) }, icon("plus"), "Tarif vergeben")),
        h("div.card-body", d.assignments.length ? h("div.list", d.assignments.map((a) => h("div.list-item",
          h("div.li-main", h("div.li-title", a.email || a.user_id), h("div.li-sub", `${names[a.plan_key] || a.plan_key}${a.until ? ` · bis ${fmtDate(a.until)}` : " · unbefristet"}${a.note ? ` · ${a.note}` : ""}`)),
          h("button.btn.sm.ghost", { onclick: async () => {
            try { await rpc("nx_admin_plan_assign", { p_user: a.user_id, p_plan: null }); toast("Zurück auf Standard"); load(); } catch (e) { toastErr(e); }
          } }, "Auf Standard")))) : h("p.faint", { style: { margin: 0 } }, "Alle Nutzer haben den Standard-Tarif."))));
  }
  function edit(p) {
    formModal(p ? `Tarif „${p.name}“` : "Neuer Tarif", [
      { name: "key", label: "Kürzel (a-z, 0-9, -)", value: p?.key || "", required: true, half: true, max: 31 },
      { name: "name", label: "Name", value: p?.name || "", required: true, half: true, max: 40 },
      { name: "price_note", label: "Preis-Hinweis (z. B. kostenlos, Spende, 3 €/Monat)", value: p?.price_note || "", max: 80 },
      { name: "description", label: "Beschreibung", type: "textarea", rows: 2, value: p?.description || "", max: 500, ai: false },
      ...LIMITS.map(([k, t]) => ({ name: "l_" + k, label: `${t} (leer = Standard, -1 = unbegrenzt)`, type: "number", value: p?.limits?.[k] ?? "", half: true, step: 1, min: -1 })),
      { name: "is_default", label: "Standard-Tarif für alle", type: "checkbox", value: !!p?.is_default },
      { name: "public", label: "Für Nutzer sichtbar", type: "checkbox", value: p ? p.public : true },
    ], async (v) => {
      const limits = {};
      for (const [k] of LIMITS) if (v["l_" + k] !== "") limits[k] = Number(v["l_" + k]);
      await rpc("nx_admin_plan_save", { p: { key: v.key, name: v.name, price_note: v.price_note, description: v.description, limits, is_default: v.is_default, public: v.public, sort: p?.sort ?? 9 } });
      toast("Gespeichert"); load();
    }, { wide: true });
  }
  function assign(plans) {
    formModal("Tarif vergeben", [
      { name: "user", label: "E-Mail des Nutzers", required: true, max: 200 },
      { name: "plan", label: "Tarif", type: "select", options: plans.map((p) => [p.key, p.name]), value: plans.find((p) => !p.is_default)?.key },
      { name: "until", label: "Gültig bis (leer = unbefristet)", type: "date" },
      { name: "note", label: "Notiz (z. B. Spende 12/2026)", max: 200 },
    ], async (v) => {
      await rpc("nx_admin_plan_assign", { p_user: v.user, p_plan: v.plan, p_until: v.until ? new Date(v.until + "T23:59:59").toISOString() : null, p_note: v.note });
      toast("Tarif vergeben"); load();
    });
  }
  const head = () => h("div.page-head",
    h("div", h("h1", "Tarife & Limits"), h("p", "Alle Funktionen für alle – du legst nur die Grenzen fest. Höhere Tarife vergibst du z. B. nach einer Spende; Abos können später daran andocken.")),
    h("div.actions", h("button.btn.primary", { onclick: () => edit(null) }, icon("plus"), "Neuer Tarif")));
  await load();
  return root;
}
