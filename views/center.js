// #/erweitern – App-, Skill- und Plugin-Center an einem Ort.
// Quelle: catalog/apps.json, catalog/skills.json, catalog/plugins.json (einheitliches Manifest, geprüft in tests/catalog.test.mjs).
// Aktivieren speichert pro Konto (nx_my_extensions); Plugins bekommen nur die Rechte, die du beim Aktivieren bestätigst.
import { h, icon, toast, toastErr, modal, empty, naNote, debounce } from "../lib/ui.js";
import { pickSkills, describePermissions } from "../lib/catalog.js";
import * as ext from "../lib/extensions.js";

const TABS = [["apps", "Apps", "box"], ["skills", "Skills", "sparkles"], ["plugins", "Plugins", "layers"], ["finder", "Skill-Finder", "search"]];
const STATUS = { geplant: ["Geplant", "b-idle"], beta: ["Beta", "b-warn"], stabil: ["Stabil", "b-ok"], veraltet: ["Veraltet", "b-bad"] };
const badge = (s) => { const [t, c] = STATUS[s] || [s, "b-idle"]; return h("span.badge", { class: c }, t); };

export default async function centerView({ args = [], admin = true } = {}) {
  let tab = TABS.some(([k]) => k === args[0]) ? args[0] : "apps";
  const [apps, skills, plugins, mine] = await Promise.all([ext.catalog("apps"), ext.catalog("skills"), ext.catalog("plugins"), ext.list().catch(() => [])]);
  const visible = (x) => admin || x.audience !== "admin";
  const on = (kind, id) => mine.find((m) => m.kind === kind && m.item_id === id && m.enabled);
  const body = h("div");

  const refresh = async () => { mine.splice(0, mine.length, ...(await ext.list())); render(); };
  const toggle = async (kind, item, perms) => {
    try {
      if (on(kind, item.id)) { await ext.remove(kind, item.id); toast(`${item.name || item.title} deaktiviert`); }
      else { await ext.save({ kind, item_id: item.id, permissions: perms || [] }); toast(`${item.name || item.title} aktiviert`); }
      await refresh();
    } catch (e) { toastErr(e); }
  };
  // Rechte-Abfrage vor dem Aktivieren: jedes Recht einzeln sichtbar, sensible hervorgehoben.
  const askPermissions = (kind, item) => {
    const perms = describePermissions(item.permissions);
    if (!perms.length) return toggle(kind, item, []);
    const m = modal(`${item.name} aktivieren?`, h("div",
      h("p", "Diese Erweiterung bekommt nur diese Rechte – nichts darüber hinaus:"),
      h("ul", perms.map((p) => h("li", p.sensitive ? h("strong", p.label, " (sensibel)") : p.label))),
      h("p.muted", "Du kannst sie jederzeit wieder deaktivieren; dann erlöschen die Rechte.")), {
      foot: [h("button.btn.ghost", { onclick: () => m.close() }, "Abbrechen"), h("button.btn.primary", { onclick: () => { m.close(); toggle(kind, item, item.permissions); } }, "Erlauben und aktivieren")],
    });
  };

  const card = (kind, item, extra) => {
    const active = !!on(kind, item.id);
    return h("div.list-item", { style: { alignItems: "flex-start" } },
      h("div.li-icon", icon(kind === "app" ? "box" : kind === "plugin" ? "layers" : "sparkles")),
      h("div.li-main",
        h("div.li-title", item.name || item.title, " ", item.status ? badge(item.status) : null, active ? h("span.badge.b-ok", "Aktiv") : null),
        h("div.li-sub", { style: { whiteSpace: "normal" } }, item.description),
        extra || null),
      h("div.row", { style: { gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" } },
        item.open ? h("a.btn.sm", { href: item.open }, icon("chevronR"), "Öffnen") : null,
        h("button.btn.sm", { class: active ? "ghost" : "primary", onclick: () => (active ? toggle(kind, item) : askPermissions(kind, item)) }, active ? "Deaktivieren" : "Aktivieren")));
  };

  const skillCard = (s) => {
    const active = !!on("skill", s.id);
    return h("div.list-item", { style: { alignItems: "flex-start" } },
      h("div.li-icon", icon("sparkles")),
      h("div.li-main",
        h("div.li-title", s.title, " ", h("span.badge.b-idle", s.area), active ? h("span.badge.b-ok", "Gemerkt") : null),
        h("div.li-sub", { style: { whiteSpace: "normal" } }, s.description),
        s.aliases?.length ? h("div.li-sub", `Fasst zusammen: ${s.aliases.join(", ")}`) : null),
      h("div.row", { style: { gap: "6px", flexWrap: "wrap", justifyContent: "flex-end" } },
        h("a.btn.sm", { href: `skills/${s.id}/SKILL.md`, target: "_blank", rel: "noopener" }, icon("book"), "Lesen"),
        h("a.btn.sm", { href: `skills/${s.id}.zip`, download: `${s.id}.zip` }, icon("download"), "ZIP"),
        h("button.btn.sm", { class: active ? "ghost" : "", onclick: () => toggle("skill", { ...s, permissions: [] }) }, active ? "Vergessen" : "Merken")));
  };

  const finder = () => {
    const out = h("div");
    const run = (text) => {
      if (!text.trim()) { out.replaceChildren(naNote("Beschreibe deinen Auftrag, z. B. „Website für mein Event mit Tickets“.")); return; }
      const picked = pickSkills(text, skills.skills);
      const byId = Object.fromEntries(skills.skills.map((s) => [s.id, s]));
      out.replaceChildren(h("div.card", h("h3", "Diese Skills passen"),
        h("div", picked.map((p) => h("div.list-item", h("div.li-icon", icon("sparkles")), h("div.li-main", h("div.li-title", byId[p.id]?.title || p.id), h("div.li-sub", p.why)),
          h("a.btn.sm", { href: `skills/${p.id}.zip`, download: `${p.id}.zip` }, icon("download"), "ZIP"))))),
        h("p.muted", "Claude wählt dieselben Skills selbst, wenn der Skill „JOPML Master“ installiert ist."));
    };
    const inp = h("input.input", { placeholder: "Was möchtest du machen?", "aria-label": "Auftrag", oninput: debounce((e) => run(e.target.value), 200) });
    run("");
    return h("div", h("div.card", h("div.field", h("label", "Auftrag"), inp)), out);
  };

  function render() {
    let content;
    if (tab === "apps") content = apps.apps.filter(visible).map((a) => card("app", a, a.requires?.length ? h("div.li-sub", `Braucht: ${a.requires.join(", ")}`) : null));
    else if (tab === "plugins") content = plugins.plugins.filter(visible).map((p) => card("plugin", p, h("div.li-sub", `Rechte: ${describePermissions(p.permissions).map((x) => x.label).join(", ") || "keine"}`)));
    else if (tab === "skills") content = skills.skills.map(skillCard);
    else content = finder();
    body.replaceChildren(...[].concat(content.length === 0 ? empty("box", "Nichts gefunden") : content));
    bar.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.t === tab));
  }
  const bar = h("div.tabs", { role: "tablist" }, TABS.map(([k, label, ic]) => h("button.tab", { "data-t": k, role: "tab", onclick: () => { tab = k; history.replaceState(null, "", `#/erweitern/${k}`); render(); } }, icon(ic), label)));
  render();
  return h("div",
    h("div.page-head", h("div", h("h1", "Erweitern"), h("p", "Apps, Skills und Plugins – einheitlich beschrieben, mit klaren Rechten."))),
    ext.live() ? null : naNote("Deine Auswahl wird vorerst nur in diesem Browser gespeichert (Konto-Speicher folgt nach Freigabe)."),
    bar, body);
}
