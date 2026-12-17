// #/pflichten – Event-Pflichten & Fristen: Eigenschaften ankreuzen → Checkliste mit Fälligkeiten → als Aufgaben übernehmen.
// Logik in lib/eventduties.js (getestet). Orientierung, keine Rechtsberatung.
import { sb, q, local } from "../lib/api.js";
import { h, icon, toast, toastErr, naNote, fmtDate } from "../lib/ui.js";
import { FIELDS, duties, asTasks } from "../lib/eventduties.js";

const STATE = { ueberfaellig: ["Überfällig", "b-bad"], bald: ["Bald fällig", "b-warn"], offen: ["Offen", "b-idle"] };

export default async function pflichtenView({ admin = true } = {}) {
  const saved = local.get("pflichten:last", { name: "", guests: 100 });
  const done = new Set(local.get(`pflichten:done:${saved.name || "-"}`, []));
  const out = h("div");
  const inputs = {};
  const nameInp = h("input.input", { value: saved.name || "", placeholder: "z. B. Raveanation", "aria-label": "Event-Name", maxlength: 80 });

  const values = () => Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.type === "checkbox" ? el.checked : el.value]));
  const refresh = () => {
    const v = values();
    local.set("pflichten:last", { ...v, name: nameInp.value.trim() });
    const list = duties(v);
    const open = list.items.filter((i) => !done.has(i.id));
    out.replaceChildren(
      h("div.card",
        h("h3", `${list.items.length} Punkte`, v.date ? ` · Event am ${fmtDate(v.date)}` : " · Datum fehlt (Fristen werden dann nicht berechnet)"),
        h("div", list.items.map((i) => {
          const [label, cls] = done.has(i.id) ? ["Erledigt", "b-ok"] : STATE[i.state];
          const cb = h("input", { type: "checkbox", checked: done.has(i.id), "aria-label": `${i.title} erledigt`, onchange: () => {
            if (cb.checked) done.add(i.id); else done.delete(i.id);
            local.set(`pflichten:done:${nameInp.value.trim() || "-"}`, [...done]); refresh();
          } });
          return h("div.list-item", { style: { alignItems: "flex-start" } }, cb,
            h("div.li-main",
              h("div.li-title", { style: { whiteSpace: "normal" } }, i.title, " ", h("span.badge", { class: cls }, label)),
              h("div.li-sub", [i.due ? `bis ${fmtDate(i.due)}${i.daysLeft !== null ? ` (${i.daysLeft < 0 ? `${-i.daysLeft} Tage drüber` : `noch ${i.daysLeft} Tage`})` : ""}` : null, i.where].filter(Boolean).join(" · ")),
              h("div.li-sub", { style: { whiteSpace: "normal" } }, i.why)));
        })),
        h("div.row", { style: { gap: "6px", marginTop: "10px" } },
          h("button.btn.primary", { disabled: !open.length, onclick: async () => {
            try {
              const rows = asTasks({ items: open }, nameInp.value.trim() || "Event").map((t) => ({ ...t, title: t.title.slice(0, 200), priority: 1 }));
              await q(sb.from(admin ? "cc_tasks" : "nx_tasks").insert(rows));
              toast(`${rows.length} Aufgaben angelegt`);
            } catch (e) { toastErr(e); }
          } }, icon("check"), `${open.length} offene als Aufgaben übernehmen`))),
      naNote(list.disclaimer));
  };

  const form = h("div.card", h("h3", "Dein Event"),
    h("div.field", h("label", "Name"), nameInp),
    FIELDS.map(([k, label, type]) => {
      const el = type === "bool" ? h("input", { type: "checkbox", checked: !!saved[k] }) : h("input.input", { type, value: saved[k] ?? "", min: type === "number" ? 0 : undefined, "aria-label": label });
      inputs[k] = el;
      el.addEventListener(type === "bool" ? "change" : "input", refresh);
      return type === "bool" ? h("label.check", el, label) : h("div.field", h("label", label), el);
    }));
  nameInp.addEventListener("change", refresh);
  refresh();
  return h("div",
    h("div.page-head", h("div", h("h1", "Pflichten & Fristen"), h("p", "Was du für dein Event erledigen musst – mit Fälligkeiten, aus deinen Angaben."))),
    h("div.grid-2", { style: { display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", alignItems: "start" } }, form, out));
}
