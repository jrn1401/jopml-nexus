// #/ideen – alle Ideen aus jrns Zeichnungen (Mindmap „Projektidee“ u. a.) mit Stand, Filter und Sprung zur Funktion.
import { h, icon, stat, empty, meter } from "../lib/ui.js";
import { IDEAS, STATUS, STAND } from "../lib/ideas.js";

const ORDER = ["du", "entscheidung", "arbeit", "teilweise", "geplant", "fertig"];

export default async function ideenView({ query }) {
  let filter = query.get("status") || "alle";
  let text = "";
  const all = IDEAS.flatMap((g) => g.items.map((i) => ({ ...i, gruppe: g.gruppe })));
  const count = (s) => all.filter((i) => i.status === s).length;
  const list = h("div");

  const link = (wo) => {
    if (!wo) return null;
    const ext = /^https?:/.test(wo);
    return h("a.btn.sm", { href: wo, ...(ext ? { target: "_blank", rel: "noopener" } : {}) }, icon(ext ? "external" : "chevronR"), "Öffnen");
  };
  const item = (i) => {
    const [label, cls] = STATUS[i.status] || [i.status, "b-idle"];
    const mark = icon(i.status === "fertig" ? "check" : ["teilweise", "arbeit"].includes(i.status) ? "zap" : "info");
    return h("div.list-item", { style: { alignItems: "flex-start" } },
      h("div.li-icon", { "aria-hidden": "true", style: i.status === "fertig" ? { color: "var(--ok, #3fb950)" } : null }, mark),
      h("div.li-main",
        h("div.li-title", i.t, " ", h("span.badge", { class: cls }, label)),
        h("div.li-sub", { style: { whiteSpace: "normal", fontStyle: "italic" } }, `„${i.zitat}“${i.quelle ? ` · ${i.quelle}` : ""}`),
        h("div.li-sub", { style: { whiteSpace: "normal" } }, i.was)),
      link(i.wo));
  };

  function draw() {
    const needle = text.trim().toLowerCase();
    const hit = (i) => (filter === "alle" || i.status === filter) && (!needle || `${i.t} ${i.zitat} ${i.was}`.toLowerCase().includes(needle));
    const groups = IDEAS.map((g) => ({ ...g, items: g.items.filter(hit).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) })).filter((g) => g.items.length);
    list.replaceChildren(...(groups.length ? groups.map((g) => h("section.card", { style: { marginBottom: "16px" } },
      h("div.card-head", h("h3", g.gruppe), h("span.sub", `${g.items.length} Idee(n)`)),
      h("div.card-body", h("div.list", g.items.map(item)))))
      : [h("div.card", empty("search", "Nichts gefunden", "Anderen Filter oder Suchbegriff probieren."))]));
  }

  const seg = h("div.seg", [["alle", "Alle"], ...ORDER.map((s) => [s, STATUS[s][0]])].map(([k, t]) => h("button", { class: k === filter ? "on" : "",
    onclick: (e) => { filter = k; seg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); draw(); } }, t)));
  const search = h("input.input", { type: "search", placeholder: "Idee suchen …", "aria-label": "Idee suchen", oninput: (e) => { text = e.target.value; draw(); } });
  draw();
  const done = Math.round(((count("fertig") + 0.5 * (count("teilweise") + count("arbeit"))) / Math.max(1, all.length)) * 100);
  return h("div",
    h("div.page-head", h("div", h("h1", "Ideen-Übersicht"), h("p", `Alle Ideen aus deinen Zeichnungen im Drawing Studio · Stand ${STAND.split("-").reverse().join(".")}`)),
      h("div.actions", h("a.btn", { href: "draw/" }, icon("draw"), "Mindmap öffnen"))),
    h("div.grid.g-4", { style: { marginBottom: "16px" } },
      stat("Ideen", String(all.length), { ic: "sparkles", sub: `${IDEAS.length} Bereiche` }),
      stat("Fertig", String(count("fertig")), { ic: "check", sub: `${count("teilweise")} teilweise` }),
      stat("In Arbeit", String(count("arbeit")), { ic: "zap", sub: `${count("geplant")} geplant` }),
      stat("Du bist dran", String(count("du") + count("entscheidung")), { ic: "info", sub: "Aufgaben und Entscheidungen" })),
    h("div.card.card-pad", { style: { marginBottom: "16px" } },
      h("div.row", { style: { justifyContent: "space-between", fontSize: "13px", marginBottom: "6px" } }, h("span", "Checkliste: Haken = fertig, Blitz = teilweise oder in Arbeit, i = offen oder deine Entscheidung"), h("strong", `${done} % erledigt`)),
      meter(done, [101, 101])),
    h("div.row", { style: { gap: "10px", flexWrap: "wrap", marginBottom: "16px" } }, seg, search),
    list);
}
