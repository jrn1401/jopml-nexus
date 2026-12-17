// Event-Pflichten & Fristen: aus den Eigenschaften eines Events eine Checkliste mit Fälligkeiten erzeugen.
// Reine Logik (node --test tests/eventduties.test.mjs). Orientierung, KEINE Rechtsberatung:
// Zuständigkeit und Fristen unterscheiden sich je Bundesland und Gemeinde – immer beim Ordnungsamt bestätigen.

export const DISCLAIMER = "Orientierung, keine Rechtsberatung. Fristen sind empfohlene Vorlaufzeiten; Bundesland und Gemeinde können anderes verlangen – beim Ordnungsamt nachfragen.";

/** Eigenschaften, nach denen gefragt wird (für das Formular). */
export const FIELDS = [
  ["date", "Datum des Events", "date"],
  ["guests", "Erwartete Gäste (gleichzeitig)", "number"],
  ["outdoor", "Draußen bzw. auf öffentlicher Fläche", "bool"],
  ["music", "Musik (DJ, Band, Playlist)", "bool"],
  ["alcohol", "Alkohol wird verkauft", "bool"],
  ["food", "Essen wird verkauft oder ausgegeben", "bool"],
  ["minors", "Gäste unter 18 möglich", "bool"],
  ["late", "Geht über 22 Uhr hinaus", "bool"],
  ["online", "Tickets oder Gästeliste online (personenbezogene Daten)", "bool"],
  ["artists", "Bezahlte Künstler (DJ, Band)", "bool"],
  ["pyro", "Feuerwerk, Pyrotechnik oder offenes Feuer", "bool"],
  ["website", "Eigene Event-Website oder Ticketseite", "bool"],
];

// [id, Titel, Bedingung(e), Tage vorher (oder Funktion → Datum), Wo/Wer, Warum]
const RULES = [
  ["versicherung", "Veranstalter-Haftpflicht abschließen", () => true, 30, "Versicherung", "Schäden an Gästen, Location oder Technik sind sonst privat zu zahlen; viele Locations verlangen den Nachweis."],
  ["location-vertrag", "Location-Vertrag schriftlich (Kapazität, Haftung, Endzeit)", () => true, 42, "Location", "Kapazität und Endzeit aus dem Vertrag bestimmen, was erlaubt ist."],
  ["gema", "Musiknutzung bei der GEMA anmelden", (e) => e.music, 14, "GEMA (online)", "Ohne Anmeldung vor dem Event verlangt die GEMA in der Regel einen deutlich höheren Tarif."],
  ["gestattung", "Ausschank anzeigen bzw. Gestattung beantragen", (e) => e.alcohol, 42, "Ordnungsamt / Gewerbeamt", "Alkoholverkauf bei einem einzelnen Event braucht je nach Land eine vorübergehende Gestattung oder Anzeige."],
  ["sondernutzung", "Veranstaltung anzeigen, Sondernutzung öffentlicher Fläche", (e) => e.outdoor, 56, "Ordnungsamt / Straßenverkehrsbehörde", "Events auf öffentlicher Fläche brauchen eine Erlaubnis; Absperrungen und Verkehr müssen geplant sein."],
  ["laerm", "Lärmschutz klären (Ausnahme für Nachtruhe ab 22 Uhr)", (e) => e.late || e.outdoor, 28, "Ordnungsamt / Umweltamt", "Nach 22 Uhr gilt Nachtruhe; laute Musik braucht oft eine Ausnahme und Rücksicht auf Nachbarn."],
  ["jugendschutz", "Jugendschutz-Konzept: Alterskontrolle, Bändchen, Erziehungsbeauftragung", (e) => e.minors, 7, "Einlass-Team", "Unter 16 nur mit Erziehungsberechtigten, 16–17 bis 24 Uhr; kein Branntwein unter 18, kein Alkohol unter 16 (JuSchG §§ 5, 9)."],
  ["versammlungsstaette", "Brandschutz, Fluchtwege und Versammlungsstätten-Regeln prüfen", (e) => e.guests > 200, 42, "Location / Bauamt", "Ab 200 Besuchern gilt in der Regel die Versammlungsstättenverordnung des Landes (Rettungswege, Ordner, Beleuchtung)."],
  ["brandschutz", "Fluchtwege freihalten, Feuerlöscher, Notausgänge kennzeichnen", (e) => !(e.guests > 200), 7, "Veranstalter", "Auch kleine Events brauchen freie Rettungswege und Feuerlöscher."],
  ["sicherheitskonzept", "Sicherheitskonzept und Ordnerdienst", (e) => e.guests > 1000, 56, "Ordnungsamt, Polizei, Feuerwehr", "Große Events verlangen meist ein abgestimmtes Sicherheitskonzept mit Ordnerzahl und Notfallplan."],
  ["sanitaet", "Sanitätsdienst beauftragen", (e) => e.guests > 500, 28, "Hilfsorganisation (DRK, ASB, Johanniter …)", "Ab mehreren hundert Gästen wird ein Sanitätsdienst empfohlen bzw. von der Behörde verlangt."],
  ["pyro", "Pyrotechnik/Feuer anzeigen und genehmigen lassen", (e) => e.pyro, 14, "Ordnungsamt / Gewerbeaufsicht", "Feuerwerk außerhalb von Silvester muss in der Regel mindestens zwei Wochen vorher angezeigt werden (SprengV § 23)."],
  ["hygiene", "Lebensmittelhygiene: Belehrung des Personals, Allergene", (e) => e.food, 14, "Gesundheitsamt", "Wer Essen ausgibt, braucht eine Belehrung nach § 43 IfSG und muss Allergene angeben."],
  ["datenschutz", "Datenschutzhinweis und Vertrag mit Ticketanbieter", (e) => e.online, 14, "Veranstalter", "Gästelisten und Ticketdaten sind personenbezogen: Datenschutzhinweis, Auftragsverarbeitung, Löschfrist."],
  ["impressum", "Impressum und Datenschutzerklärung auf der Event-Seite", (e) => e.website, 21, "Website", "Geschäftsmäßige Websites brauchen ein Impressum (§ 5 DDG) und eine Datenschutzerklärung."],
  ["ksk", "Künstlersozialabgabe melden", (e) => e.artists, (d) => new Date(Date.UTC(d.getUTCFullYear() + 1, 2, 31)), "Künstlersozialkasse", "Honorare an Künstler sind bis 31. März des Folgejahres zu melden (abgabepflichtig je nach Umfang)."],
  ["steuer", "Einnahmen und Umsatzsteuer festhalten (Kleinunternehmer?)", () => true, -14, "Buchhaltung / Steuerberater", "Ticket- und Getränkeeinnahmen sind zu versteuern; Kleinunternehmerregel prüfen."],
];

const DAY = 86400000;
const toDate = (d) => (d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T00:00:00Z`));
const iso = (d) => d.toISOString().slice(0, 10);

/** Normalisiert Formular- oder Event-Daten (Strings „on“/„true“, Zahlen als Text). */
export function normalize(raw = {}) {
  const b = (v) => v === true || v === "true" || v === "on" || v === 1 || v === "1";
  return {
    date: raw.date ? String(raw.date).slice(0, 10) : null,
    guests: Math.max(0, Number(raw.guests) || 0),
    ...Object.fromEntries(FIELDS.filter(([, , t]) => t === "bool").map(([k]) => [k, b(raw[k])])),
  };
}

/**
 * Erzeugt die Pflichtenliste. today = Bezugstag für „überfällig“ (Standard: heute).
 * Rückgabe: { items: [{ id, title, where, why, due, daysLeft, state: "offen"|"bald"|"ueberfaellig" }], disclaimer }
 * Sortiert nach Fälligkeit. Ohne Datum: due = null, state "offen".
 */
export function duties(raw, { today = new Date() } = {}) {
  const e = normalize(raw);
  const ev = e.date ? toDate(e.date) : null;
  const t0 = toDate(iso(today instanceof Date ? today : toDate(today)));
  const items = [];
  for (const [id, title, cond, lead, where, why] of RULES) {
    if (!cond(e)) continue;
    let due = null;
    if (ev) due = typeof lead === "function" ? lead(ev) : new Date(ev.getTime() - lead * DAY);
    const daysLeft = due ? Math.round((due - t0) / DAY) : null;
    const state = daysLeft === null ? "offen" : daysLeft < 0 ? "ueberfaellig" : daysLeft <= 7 ? "bald" : "offen";
    items.push({ id, title, where, why, due: due ? iso(due) : null, daysLeft, state });
  }
  items.sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.id.localeCompare(b.id));
  return { items, disclaimer: DISCLAIMER };
}

/** Für den Export als Aufgaben (nx_tasks): Titel + Fälligkeit + Notiz. */
export function asTasks(list, eventName = "Event") {
  return list.items.map((i) => ({ title: `${eventName}: ${i.title}`, due: i.due ? `${i.due}T09:00:00Z` : null, note: `${i.where} – ${i.why}\n\n${DISCLAIMER}` }));
}
