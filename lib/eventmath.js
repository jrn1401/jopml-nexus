// Event-Rechnung ohne Oberfläche: Kosten, Tickets (auch live aus Eventfrog), Bar, Garderobe, Break-even, Szenarien, Ticket-Tempo.
// Keine Imports – läuft im Browser und in Node (Tests: tests/eventmath.test.mjs).
// Kosten-Katalog: staff = Personen × Stunden × €/h · loc = kann im Location-Preis enthalten sein
export const COSTS = [
  ["security", "Security", "staff", true, "Faustregel: ab 100 Gästen mind. 2, je weitere 100 Gäste +1"],
  ["einlass", "Einlass / Kasse", "staff", true, ""], ["bar", "Bar-Personal", "staff", true, ""], ["garderobe", "Garderoben-Personal", "staff", true, ""],
  ["dj", "DJ / Künstler-Gagen", "fixed", false, ""], ["ton", "Ton / PA", "fixed", true, ""], ["licht", "Licht / DMX / Nebel", "fixed", true, ""],
  ["gema", "GEMA", "fixed", false, "Musik öffentlich → GEMA anmelden; Kosten je nach Raumgröße/Eintritt"], ["versicherung", "Veranstalter-Haftpflicht", "fixed", true, ""],
  ["getraenke", "Getränke-Einkauf (wenn nicht über Bar unten)", "fixed", false, "Leer lassen, wenn du die Bar unten einträgst"], ["deko", "Deko / Bühne", "fixed", false, ""],
  ["werbung", "Werbung / Ads", "fixed", false, ""], ["druck", "Druck (Flyer, Bänder, Plakate)", "fixed", false, ""], ["reinigung", "Reinigung / Müll", "fixed", true, ""],
  ["sani", "Sanitätsdienst", "fixed", true, "Bei größeren Events oft Auflage"], ["genehmigung", "Genehmigung / Gestattung", "fixed", false, ""], ["toiletten", "Toiletten / Mobil-WC", "fixed", true, ""],
  ["strom", "Strom / Aggregat", "fixed", true, ""], ["transport", "Transport / Miete Material", "fixed", false, ""], ["sonstiges", "Sonstiges / Puffer", "fixed", false, "Empfehlung: 5–10 % Puffer"],
];
export const emptyCalc = (a = {}) => ({
  guests: Number(a.guests) || Number(a.capacity) || 100,
  location: { net: 0, vat: 19, note: "" },
  costs: {}, tickets: [{ name: "Ticket", qty: Number(a.capacity || a.guests) || 100, price: Number(a.ticket_price) || 0 }], free: 0, feeBuyer: true, feePct: 0,
  door: { qty: 0, price: 0 }, bar: [], wardrobe: { price: 2, rate: 60 }, change: 0, buffer: 0,
  ...(Number(a.capacity) ? { cap: Number(a.capacity) } : {}),
});
export const num = (v) => (Number.isFinite(+v) ? +v : 0);
export const r2 = (x) => Math.round(x * 100) / 100;

// Ticket-Kategorie mit Preisstufen: phases [{until:"YYYY-MM-DD", price, qty?}] – danach gilt „price“ (Endpreis)
export function catRevenue(t, mode = "avg") {
  const ph = (t.phases || []).filter((p) => num(p.price) > 0 && (p.until || p.qty));
  if (num(t.priceEnd) > 0 && !ph.length) { const a = num(t.price), b = num(t.priceEnd); return num(t.qty) * (mode === "start" ? a : mode === "end" ? b : (a + b) / 2); }
  if (mode === "start" && ph.length) return num(t.qty) * num(ph[0].price);
  if (mode === "end") return num(t.qty) * num(t.price || ph.at(-1)?.price);
  if (!ph.length) return num(t.qty) * num(t.price);
  let left = num(t.qty), rev = 0;
  const withQty = ph.filter((p) => num(p.qty) > 0);
  if (withQty.length) { for (const p of withQty) { const q = Math.min(left, num(p.qty)); rev += q * num(p.price); left -= q; } return rev + left * num(t.price || ph.at(-1).price); }
  const prices = [...ph.map((p) => num(p.price)), num(t.price) || ph.at(-1).price];
  return num(t.qty) * prices.reduce((a, b) => a + b, 0) / prices.length;
}
export function currentPrice(t, today = new Date().toISOString().slice(0, 10)) {
  const p = (t.phases || []).filter((x) => x.until && num(x.price) > 0).sort((a, b) => a.until.localeCompare(b.until)).find((x) => x.until >= today);
  return p ? num(p.price) : num(t.price);
}
// Live-Kalkulation: echte Verkäufe je Kategorie (Eventfrog) + Rest zum aktuellen Preis.
// Aktueller Preis = höherer Wert aus „Preis jetzt“ und Preis des zuletzt verkauften Tickets › sonst Preisstufe nach Datum › Startpreis.
const normName = (x) => String(x || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9äöüß]+/g, " ").trim();
export function withLive(calc, tickets) {
  const tiers = Array.isArray(tickets?.tiers) ? tickets.tiers : [];
  if (!calc || !calc.live || !tiers.length) return calc;
  return { ...calc, _live: tiers, _liveAt: tickets.as_of || tickets.updated_at || null, _liveCap: num(tickets.shop_capacity) || null };
}
export function liveTier(t, i, tiers) {
  const n = normName(t.name);
  return tiers.find((x) => x.name === t.name) || tiers.find((x) => normName(x.name) === n) || tiers.find((x) => n && (normName(x.name).startsWith(n) || n.startsWith(normName(x.name)))) || null;
}
// der höhere Wert aus „Preis jetzt“ (von Hand) und letztem echten Verkaufspreis – so veraltet ein eingetragener Preis nicht, wenn Eventfrog weiter erhöht
const maxPrice = (t) => Math.max(num(t.price), num(t.priceEnd), num(t.priceNow), ...(t.phases || []).map((p) => num(p.price)));
export function nowPrice(t, tier) {
  let lp = num(tier?.last_price); const mx = maxPrice(t);
  if (mx && lp > mx * 1.05) { const k = Math.round(lp / mx); lp = k > 1 && Math.abs(lp / k - mx) < 0.06 * mx ? lp / k : mx; }   // Sammelbestellung → durch Anzahl teilen
  return Math.max(num(t.priceNow), lp) || currentPrice(t);
}
// Rest-Tickets verteilen: "order" = Kategorien der Reihe nach · "mix" = anteilig nach offenem Kontingent (realistischer, wenn alle gleichzeitig verkauft werden)
function allocate(open, left, mode) {
  const out = open.map(() => 0); let rest = Math.max(0, Math.floor(left));
  if (mode !== "mix") { open.forEach((o, i) => { const q = Math.min(rest, o); out[i] = q; rest -= q; }); return out; }
  const tot = open.reduce((a, b) => a + b, 0); if (!tot) return out;
  const take = Math.min(rest, tot), raw = open.map((o) => (o / tot) * take);
  raw.forEach((r, i) => { out[i] = Math.min(open[i], Math.floor(r)); });
  let missing = take - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0; missing > 0 && k < order.length * 2; k++) { const i = order[k % order.length][1]; if (out[i] < open[i]) { out[i]++; missing--; } }
  return out;
}
export function compute(c0, mode = "avg") {
  const c = { ...emptyCalc(), ...(c0 || {}) };
  // Stufen: now = nur bereits verkauft · min = vorsichtig · avg = erwartet · max = optimistisch
  const lvl = mode === "min" ? "min" : mode === "max" ? "max" : mode === "now" ? "now" : "avg";
  const pMode = mode === "min" ? "start" : mode === "max" ? "end" : mode === "now" ? "start" : mode;
  // Bar & Garderobe: bei barRange:false in allen Szenarien gleich pro Gast (nur die Gästezahl ändert sich)
  const fac = c.barRange === false ? 1 : lvl === "min" ? 0.75 : lvl === "max" ? 1.25 : 1;
  const capLim = num(c.cap);
  const Gexp = Math.max(0, num(c.guests));
  const capAll = (c.tickets || []).reduce((s, t) => s + num(t.qty), 0) + num(c.door?.qty);
  let G = lvl === "min" ? (num(c.guestsMin) || Math.round(Gexp * 0.7)) : lvl === "max" ? (num(c.guestsMax) || Math.round(Gexp * 1.2)) : Gexp;
  if (lvl === "max" && capAll) G = Math.min(G, Math.max(capAll, Gexp));
  if (capLim) G = Math.min(G, capLim);                  // nie mehr Gäste, als die Location erlaubt
  const live = Array.isArray(c._live) && c._live.length ? c._live : null;
  const liveSold = live ? (c.tickets || []).reduce((s, t, i) => s + num(liveTier(t, i, live)?.sold), 0) : 0;
  if (lvl === "now" && live) G = liveSold;
  G = Math.max(0, G, liveSold);   // nie weniger Gäste als schon Tickets verkauft
  const locGross = num(c.location?.net) * (1 + num(c.location?.vat) / 100);
  const lines = [];
  if (locGross) lines.push(["Location (brutto)", locGross]);
  for (const [id, label, kind] of COSTS) {
    const x = c.costs?.[id]; if (!x || x.st !== "cost") continue;
    const v = kind === "staff" ? num(x.persons) * num(x.hours) * num(x.rate) + num(x.amount) : num(x.amount);
    if (v) lines.push([label, v]);
  }
  for (const x of c.extra || []) if (num(x.amount)) lines.push([x.name || "Extra", num(x.amount)]);
  const fixed = lines.reduce((s, l) => s + l[1], 0);
  const buffer = fixed * num(c.buffer) / 100;
  const tixAll = (c.tickets || []).filter((t) => num(t.qty));
  const catSum = tixAll.reduce((s, t) => s + num(t.qty), 0);
  const quota = num(c.quota);                            // Gesamtkontingent im Ticket-Shop (begrenzt alle Kategorien zusammen)
  const avail = quota ? Math.min(catSum, quota) : catSum;
  const presale = Math.min(avail, Math.max(0, G - num(c.door?.qty)));
  const fill = c.fill === "mix" ? "mix" : "order";
  let cats;
  if (live) {
    // verkauft ist fest; der Rest bis zur Gästezahl wird verteilt (Reihenfolge oder anteilig) und zum aktuellen Preis (min) bis Endpreis (max) gerechnet
    const tiers = tixAll.map((t, i) => liveTier(t, i, live));
    const sold = tiers.map((x) => num(x?.sold));
    const rem = allocate(tixAll.map((t, i) => Math.max(0, num(t.qty) - sold[i])), Math.max(0, presale - liveSold), fill);
    cats = tixAll.map((t, i) => {
      const tier = tiers[i], soldRev = num(tier?.revenue);
      const pNow = nowPrice(t, tier), pEnd = Math.max(pNow, num(t.priceEnd) || num(t.price));
      const p = pMode === "start" ? pNow : pMode === "end" ? pEnd : (pNow + pEnd) / 2;
      const used = sold[i] + rem[i], rev = soldRev + rem[i] * p;
      return { name: t.name || "Ticket", qty: num(t.qty), used, rev, avg: used ? rev / used : 0, t, live: true, sold: sold[i], soldRev, rem: rem[i], pNow, pEnd, pRem: p, lastAt: tier?.last_at || null };
    });
  } else {
    const use = allocate(tixAll.map((t) => num(t.qty)), presale, fill);
    cats = tixAll.map((t, i) => { const used = use[i]; const rev = catRevenue({ ...t, qty: used }, pMode); return { name: t.name || "Ticket", qty: num(t.qty), used, rev, avg: used ? rev / used : 0, t }; });
  }
  const tixQty = cats.reduce((s, x) => s + x.used, 0);
  const tixGross = cats.reduce((s, x) => s + x.rev, 0);
  // Ticket-Gebühren nur, wenn du sie trägst: % vom Umsatz + fester Betrag pro Ticket, ggf. zzgl. MwSt
  const feeAmt = c.feeBuyer ? 0 : (tixGross * num(c.feePct) / 100 + tixQty * num(c.feeFixed)) * (1 + num(c.feeVat) / 100);
  const fee = tixGross ? feeAmt / tixGross : 0;
  const tixRev = tixGross - feeAmt;
  // Freikarten: im Plan zahlen sie nicht; live ist der echte Umsatz schon ohne sie
  const paid = live ? tixQty : Math.max(0, tixQty - num(c.free));
  const tixIncome = live ? tixRev : tixRev * (paid / (tixQty || 1));
  const avgPrice = tixQty ? tixIncome / tixQty : 0;
  // Abendkasse gibt es erst am Abend: „Stand jetzt“ rechnet sie nicht mit
  const doorRev = lvl === "now" ? 0 : num(c.door?.qty) * num(c.door?.price);
  // Freigetränke (z. B. VIP): diese Gäste kaufen nichts an der Bar, ihre Getränke kosten den Einkaufspreis
  const perSell = (c.bar || []).reduce((s, b) => s + num(b.sell) * num(b.per), 0);
  const perBuy = (c.bar || []).reduce((s, b) => s + num(b.buy) * num(b.per), 0);
  const perDrinks = (c.bar || []).reduce((s, b) => s + num(b.per), 0);
  const avgBuy = perDrinks ? perBuy / perDrinks : 0;
  const freeG = cats.reduce((s, x) => s + (num(x.t.drinks) > 0 ? x.used : 0), 0);
  const freeDrinkCost = cats.reduce((s, x) => s + x.used * num(x.t.drinks), 0) * avgBuy;
  const barG = Math.max(0, G - freeG);
  const barRev = perSell * fac * barG;
  const barBuy = perBuy * fac * barG + freeDrinkCost;
  const wRate = Math.min(100, num(c.wardrobe?.rate) * fac);
  const wItems = c.wardrobe?.mode === "person" ? 1 : (num(c.wardrobe?.items) || 1);
  const ward = num(c.wardrobe?.price) * G * wRate / 100 * wItems;
  const perGuestExtra = G ? (barRev - barBuy + ward) / G : 0;
  const costs = fixed + buffer + barBuy;
  const income = tixIncome + doorRev + barRev + ward;
  const totalFixed = fixed + buffer;
  const beAll = avgPrice + perGuestExtra > 0 ? Math.ceil(totalFixed / (avgPrice + perGuestExtra)) : null;
  const beTickets = avgPrice > 0 ? Math.ceil(totalFixed / avgPrice) : null;
  const result = income - costs;
  const scen = [0.5, 0.75, 1].map((p) => { const g = Math.round(G * p); return [p, g, r2(g * avgPrice + g * perGuestExtra - totalFixed)]; });
  // Hinweise, die man sofort sehen muss
  const warn = [];
  if (capLim && quota > capLim) warn.push(`Das Gesamtkontingent im Ticket-Shop (${quota}) ist größer als die erlaubten ${capLim} Personen. Im Shop auf ${capLim} senken.`);
  else if (capLim && !quota && catSum > capLim) warn.push(`Die Ticket-Kategorien ergeben zusammen ${catSum} Tickets, erlaubt sind ${capLim} Personen. Im Formular „Gesamtkontingent im Shop“ eintragen (oder im Shop begrenzen).`);
  if (capLim && num(c._liveCap) > capLim) warn.push(`Im Ticket-Shop ist das Gesamtkontingent ${c._liveCap} – mehr als die ${capLim} erlaubten Personen. Sofort auf ${capLim} senken.`);
  if (capLim && liveSold > capLim) warn.push(`Schon ${liveSold} Tickets verkauft – mehr als ${capLim} erlaubte Personen!`);
  if ((c.costs?.getraenke?.st === "cost") && (c.bar || []).length) warn.push("Getränke-Einkauf steht bei den Kosten UND die Bar ist ausgefüllt – der Einkauf wird doppelt gezählt.");
  const feeFrac = tixGross ? feeAmt / tixGross : (c.feeBuyer ? 0 : num(c.feePct) / 100);
  const barPer = (perSell - perBuy) * fac, wardPer = num(c.wardrobe?.price) * Math.min(100, num(c.wardrobe?.rate) * fac) / 100 * wItems;
  const perCat = cats.map((x) => {
    const p = x.live ? x.pNow : num(x.t.price) || num(x.t.priceEnd);
    const ticket = p * (1 - feeFrac) - (c.feeBuyer ? 0 : num(c.feeFixed) * (1 + num(c.feeVat) / 100));
    const extra = num(x.t.drinks) > 0 ? -num(x.t.drinks) * avgBuy + wardPer : barPer + wardPer;
    return { name: x.name, open: Math.max(0, x.qty - (x.live ? x.sold : 0)), price: r2(p), fee: r2(p - ticket), drinks: num(x.t.drinks), bar: r2(num(x.t.drinks) > 0 ? -num(x.t.drinks) * avgBuy : barPer), ward: r2(wardPer), per: r2(ticket + extra) };
  });
  const out = { live: !!live, perCat, catSum, quota: quota || null, liveSold, G, Gexp, lvl, fac, wRate, wItems, lines, cats, avail, presale, tixGross: r2(tixGross), fee, feeAmt: r2(feeAmt), mode, fixed: r2(fixed), buffer: r2(buffer), locGross: r2(locGross), tixQty, paid, tixRev: r2(tixIncome), avgPrice: r2(avgPrice), doorRev: r2(doorRev), barRev: r2(barRev), barBuy: r2(barBuy), ward: r2(ward),
    freeG, freeDrinkCost: r2(freeDrinkCost), barG, cap: capLim || null, fill, warn, perGuestExtra: r2(perGuestExtra), costs: r2(costs), income: r2(income), result: r2(result), beAll, beTickets, scen, totalFixed: r2(totalFixed) };
  if (mode === "avg") {
    const X = { min: compute(c0, "min"), max: compute(c0, "max") };
    out.priceScen = [["Minimum", X.min], ["Durchschnitt", null], ["Maximum", X.max]].map(([l, Y]) => [l, Y ? Y.result : out.result, Y ? Y.beAll : out.beAll, Y ? Y.tixRev : out.tixRev, Y ? Y.G : G, Y ? Y.income : out.income, Y ? Y.costs : out.costs]);
    // Stand jetzt (nur bereits verkaufte Tickets) und wie viele Tickets noch bis zur schwarzen Null fehlen
    if (live) {
      const N = compute(c0, "now"); out.now = N;
      // N.result = verkaufte Tickets + Bar & Garderobe, die genau diese Gäste am Abend voraussichtlich bringen − Fixkosten
      // N.cash   = nur das echte Ticket-Geld (nach Gebühr) − Fixkosten: so viel ist heute wirklich gedeckt
      N.cash = r2(N.tixRev - N.totalFixed);
      const dG = G - N.G, marg = dG > 0 ? (out.result - N.result) / dG : (avgPrice + perGuestExtra);
      out.marginal = r2(marg);
      out.beMore = N.result >= 0 ? 0 : marg > 0 ? Math.ceil(-N.result / marg) : null;
      // Break-even-Punkt: schon erreicht → der echte Punkt (aus den verkauften Tickets), nicht die heutige Verkaufszahl
      out.beAt = out.beMore === null ? null : N.result >= 0 ? Math.min(N.G, N.beAll ?? N.G) : N.G + out.beMore;
      // Nur mit Ticket-Geld (ohne Bar/Garderobe): wie viele Tickets fehlen noch, bis die Fixkosten bezahlt sind
      const margT = dG > 0 ? (out.tixRev - N.tixRev) / dG : avgPrice;
      out.marginalTix = r2(margT);
      out.beTixMore = N.cash >= 0 ? 0 : margT > 0 ? Math.ceil(-N.cash / margT) : null;
      out.beTixAt = out.beTixMore === null ? null : N.cash >= 0 ? Math.min(N.G, N.beTickets ?? N.G) : N.G + out.beTixMore;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Ticket-Analyse
// tickets: { sold, revenue, capacity, tiers, daily:[{d,n}] } · snaps: [{at, sold}] (optional, für Uhrzeiten)
export function analyze({ tickets = {}, eventDate, capacity, breakEven, snaps = [] }) {
  const sold = num(tickets.sold), cap = num(capacity || tickets.capacity);
  let daily = Array.isArray(tickets.daily) ? tickets.daily.filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.d)) : [];
  if (!daily.length && snaps.length > 1) { const m = new Map(); for (let i = 1; i < snaps.length; i++) { const dd = new Date(snaps[i].at).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }); m.set(dd, (m.get(dd) || 0) + Math.max(0, snaps[i].sold - snaps[i - 1].sold)); } daily = [...m].map(([d, n]) => ({ d, n })); }
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
  const first = daily[0]?.d;
  const daysSince = first ? Math.max(1, Math.round((Date.parse(today) - Date.parse(first)) / 864e5) + 1) : null;
  const avgDay = daysSince ? sold / daysSince : null;
  const last7 = daily.filter((x) => Date.parse(x.d) > Date.parse(today) - 7 * 864e5).reduce((s, x) => s + x.n, 0);
  const rate7 = daily.length ? last7 / Math.min(7, daysSince || 7) : null;
  const daysLeft = eventDate ? Math.max(0, Math.ceil((new Date(eventDate) - Date.now()) / 864e5)) : null;
  const rate = rate7 ?? avgDay;
  const forecast = rate !== null && daysLeft !== null ? Math.round(sold + rate * daysLeft) : null;
  const needSell = cap && daysLeft ? Math.max(0, cap - sold) / Math.max(1, daysLeft) : null;
  const needBE = breakEven && daysLeft ? Math.max(0, breakEven - sold) / Math.max(1, daysLeft) : null;
  const soldOutIn = rate > 0 && cap ? Math.ceil(Math.max(0, cap - sold) / rate) : null;
  const wd = [0, 0, 0, 0, 0, 0, 0]; for (const x of daily) wd[(new Date(`${x.d}T12:00:00`).getDay() + 6) % 7] += x.n;
  const hours = Array(24).fill(0); let hasHours = false;
  for (let i = 1; i < snaps.length; i++) { const dlt = snaps[i].sold - snaps[i - 1].sold; if (dlt > 0) { hasHours = true; hours[+new Date(snaps[i].at).toLocaleString("de-DE", { hour: "2-digit", hour12: false, timeZone: "Europe/Berlin" })] += dlt; } }
  const best = daily.reduce((b, x) => (x.n > (b?.n || 0) ? x : b), null);
  return { sold, cap, daily, daysSince, avgDay, rate7, rate, daysLeft, forecast, needSell, needBE, soldOutIn, wd, hours, hasHours, best, revenue: num(tickets.revenue) };
}

// Neue Kalkulation (z. B. aus dem Projekt) mit der alten zusammenführen: leere/0-Werte überschreiben nie vorhandene Angaben
export function mergeCalc(oldC, newC) {
  if (!oldC) return newC;
  const empty = (v) => v === null || v === undefined || v === "" || v === 0 || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.values(v).some((x) => !empty(x)));
  const m = (a, b) => {
    if (Array.isArray(b)) return empty(b) ? a : b;
    if (b && typeof b === "object") { const out = { ...(a || {}) }; for (const k of Object.keys(b)) out[k] = m(a?.[k], b[k]); return out; }
    return empty(b) ? a : b;
  };
  return m(oldC, newC);
}
