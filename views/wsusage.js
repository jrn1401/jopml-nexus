// #/verbrauch im Nutzerbereich: eigener KI-Verbrauch (Anfragen und Tokens pro Tag) und die Tagesgrenze aus dem Tarif.
import { rpc } from "../lib/api.js";
import { h, fmtNum, stat } from "../lib/ui.js";
import { barChart, PALETTE } from "../lib/charts.js";

export async function userUsagePage() {
  const u = await rpc("nx_my_ai_usage", { p_days: 30 });
  const days = u?.days || [];
  const req = days.reduce((a, d) => a + Number(d.requests || 0), 0), tok = days.reduce((a, d) => a + Number(d.tokens || 0), 0);
  const today = days[days.length - 1] || { requests: 0 };
  const lim = Number(u?.limit ?? -2);
  const labels = days.map((d) => new Date(d.day).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }));
  return h("div",
    h("div.page-head", h("div", h("h1", "Verbrauch"), h("p", "Deine KI-Nutzung der letzten 30 Tage – nur deine eigenen Anfragen."))),
    h("div.grid.g-3", { style: { marginBottom: "16px" } },
      stat("Heute", fmtNum(today.requests), { ic: "sparkles", sub: lim >= 0 ? `von ${fmtNum(lim)} Anfragen pro Tag` : lim === -1 ? "unbegrenzt" : "Standard-Grenze" }),
      stat("Anfragen (30 Tage)", fmtNum(req), { ic: "activity" }),
      stat("Tokens (30 Tage)", fmtNum(tok), { ic: "layers" })),
    h("section.card", h("div.card-head", h("h3", "Anfragen pro Tag")), h("div.card-body",
      barChart(labels, [{ name: "Anfragen", values: days.map((d) => Number(d.requests || 0)), color: PALETTE[0] }], { height: 200, emptyText: "Noch keine KI-Anfragen" }))),
    h("p.faint", { style: { fontSize: "12.5px", marginTop: "14px" } }, "Mehr Anfragen pro Tag gibt es mit einem höheren Tarif (Einstellungen › Mein Tarif). Eigene API-Schlüssel unter „API-Schlüssel“ zählen nicht gegen diese Grenze."));
}
