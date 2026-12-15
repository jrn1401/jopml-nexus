// Tests für die Event-Rechnung (lib/eventmath.js) – laufen ohne Browser: node --test tests/eventmath.test.mjs
// Grundlage sind die echten Zahlen von Raveanation VOL.001 (Stand 15.12.2026: 133 von 200 Tickets verkauft).
import { test } from "node:test";
import assert from "node:assert/strict";
import { compute, withLive } from "../lib/eventmath.js";

const calc = {
  live: true, cap: 200, guests: 170, guestsMin: 133, guestsMax: 200, fill: "mix", free: 0, buffer: 0, change: 800,
  barRange: false, bar: [], door: { qty: 0, price: 0 }, extra: [],
  feeBuyer: false, feePct: 2.308, feeFixed: 0, feeVat: 0,
  location: { net: 1000, vat: 19 },
  costs: { gema: { st: "cost", amount: 670 }, versicherung: { st: "cost", amount: 150 }, bar: { st: "loc" }, security: { st: "loc" } },
  wardrobe: { mode: "teil", price: 2, rate: 70, items: 1 },
  tickets: [
    { name: "Early Raver (16+, Ausweis Pflicht)", qty: 50, price: 12, priceEnd: 13.5, phases: [] },
    { name: "Regular Raver (16+, Ausweis Pflicht)", qty: 109, price: 16, phases: [] },
    { name: "Friends von Jaron und Shevno2", qty: 40, price: 13, phases: [] },
    { name: "VIP RAVER(16+, Ausweis Pflicht)", qty: 1, price: 60, phases: [] },
  ],
};
const tickets = { sold: 133, revenue: 1939.07, capacity: 200, as_of: "2026-12-15T22:00:03Z", tiers: [
  { name: "Early Raver (16+, Ausweis Pflicht)", sold: 50, revenue: 606.63, capacity: 50, last_price: 12.82 },
  { name: "Regular Raver (16+, Ausweis Pflicht)", sold: 82, revenue: 1272.44, capacity: 150, last_price: 16 },
  { name: "VIP", sold: 0, revenue: 0, capacity: 20, price: 10, last_price: null },
  { name: "VIP RAVER(16+, Ausweis Pflicht)", sold: 1, revenue: 60, capacity: 20, last_price: 60 },
  { name: "Friends von Jaron und Shevno2", sold: 0, revenue: 0, capacity: 40, last_price: null },
] };
const R = compute(withLive(calc, tickets));

test("Kosten: Location brutto + GEMA + Versicherung", () => {
  assert.equal(R.costs, 2010);
  assert.equal(R.totalFixed, 2010);
});

test("Stand jetzt: nur echtes Ticket-Geld nach Gebühr minus Fixkosten", () => {
  assert.equal(R.now.G, 133);
  assert.equal(R.now.tixGross, 1939.07);
  assert.equal(R.now.feeAmt, 44.75);                 // 2,308 % von 1.939,07 €
  assert.equal(R.now.cash, -115.68);                 // 1.894,32 € − 2.010 €
  assert.equal(R.now.result, 70.52);                 // + Garderobe 133 × 70 % × 2 € = 186,20 €
});

test("Break-even schon erreicht: zeigt den echten Punkt, nicht die heutige Verkaufszahl", () => {
  assert.equal(R.beMore, 0);
  assert.equal(R.beAt, 129);                         // 2.010 € ÷ (14,24 € Ticket + 1,40 € Garderobe) = 128,5 → 129
  assert.notEqual(R.beAt, R.now.G);
});

test("Break-even nur mit Ticket-Geld: es fehlen noch Tickets", () => {
  assert.equal(R.beTixMore, 9);                      // 115,68 € ÷ 13,89 € je weiterem Ticket (Mix Regular/Friends)
  assert.equal(R.beTixAt, 142);
});

test("Szenarien: Durchschnitt 170 Gäste, Maximum ausverkauft 200", () => {
  assert.equal(R.G, 170);
  assert.equal(R.result, 636.18);
  const max = R.priceScen[2];
  assert.equal(max[4], 200);
  assert.equal(max[1], 1094.34);                     // 814,34 € aus Tickets + 280 € Garderobe
});

test("Stand jetzt zählt keine Abendkasse, die noch nicht verkauft ist", () => {
  const X = compute(withLive({ ...calc, door: { qty: 20, price: 20 } }, tickets));
  assert.equal(X.now.doorRev, 0);
  assert.equal(X.now.cash, R.now.cash);
  assert.equal(X.doorRev, 400);                      // im Plan zählt sie weiter
});

test("Break-even noch nicht erreicht: beAt = verkauft + fehlende Tickets", () => {
  const X = compute(withLive({ ...calc, costs: { ...calc.costs, werbung: { st: "cost", amount: 300 } } }, tickets));
  assert.ok(X.now.result < 0);
  assert.ok(X.beMore > 0);
  assert.equal(X.beAt, X.now.G + X.beMore);
});
