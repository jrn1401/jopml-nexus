// Event-Pflichten & Fristen. Lauf: node --test tests/eventduties.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { duties, normalize, asTasks, DISCLAIMER } from "../lib/eventduties.js";

const ids = (r) => r.items.map((i) => i.id);
const today = new Date("2026-12-17T10:00:00Z");

test("kleines Event ohne Extras: nur Grundpflichten", () => {
  const r = duties({ date: "2027-02-20", guests: 50 }, { today });
  assert.deepEqual(ids(r).sort(), ["brandschutz", "location-vertrag", "steuer", "versicherung"]);
  assert.equal(r.disclaimer, DISCLAIMER);
});

test("Rave mit DJ, Alkohol, Jugendlichen, 250 Gästen, bis 4 Uhr", () => {
  const r = duties({ date: "2027-02-20", guests: 250, music: true, alcohol: true, minors: true, late: true, online: true, artists: true, website: true }, { today });
  for (const id of ["gema", "gestattung", "jugendschutz", "laerm", "versammlungsstaette", "datenschutz", "ksk", "impressum"]) assert.ok(ids(r).includes(id), id);
  assert.ok(!ids(r).includes("brandschutz"), "ab 200 ersetzt durch Versammlungsstätte");
  assert.ok(!ids(r).includes("sicherheitskonzept"));
  const gema = r.items.find((i) => i.id === "gema");
  assert.equal(gema.due, "2027-02-06");
  assert.equal(r.items.find((i) => i.id === "ksk").due, "2028-03-31");
  assert.equal(r.items.find((i) => i.id === "steuer").due, "2027-03-06", "Steuer: nach dem Event");
  // sortiert nach Fälligkeit
  const dues = r.items.map((i) => i.due);
  assert.deepEqual(dues, [...dues].sort());
});

test("große Events brauchen Sicherheitskonzept und Sanitätsdienst", () => {
  const r = duties({ date: "2027-06-01", guests: 1500, outdoor: true, pyro: true, food: true }, { today });
  for (const id of ["sicherheitskonzept", "sanitaet", "sondernutzung", "pyro", "hygiene", "laerm"]) assert.ok(ids(r).includes(id), id);
});

test("Zustände: überfällig, bald, offen", () => {
  const r = duties({ date: "2026-12-30", guests: 100, music: true, alcohol: true }, { today });
  const st = Object.fromEntries(r.items.map((i) => [i.id, i.state]));
  assert.equal(st.gestattung, "ueberfaellig");   // 42 Tage vorher = 18.11.
  assert.equal(st.gema, "ueberfaellig");         // 16.12.
  assert.equal(st.brandschutz, "bald");           // 23.12. → 6 Tage
  assert.equal(r.items.find((i) => i.id === "brandschutz").daysLeft, 6);
});

test("ohne Datum: keine Fristen, alles offen", () => {
  const r = duties({ guests: 10, music: true });
  assert.ok(r.items.every((i) => i.due === null && i.state === "offen"));
});

test("Formularwerte werden normalisiert", () => {
  assert.deepEqual(normalize({ guests: "120", music: "on", alcohol: "false", date: "2027-01-05T20:00" }).guests, 120);
  const n = normalize({ music: "on", alcohol: "false" });
  assert.equal(n.music, true); assert.equal(n.alcohol, false); assert.equal(n.date, null);
  assert.equal(normalize({ guests: -5 }).guests, 0);
});

test("Export als Aufgaben", () => {
  const t = asTasks(duties({ date: "2027-02-20", guests: 50 }, { today }), "Rave");
  assert.ok(t.every((x) => x.title.startsWith("Rave: ") && x.due.endsWith("T09:00:00Z") && x.note.includes("keine Rechtsberatung")));
});
