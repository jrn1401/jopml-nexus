---
name: event-management
description: "Events (z. B. Raveanation) planen: Kalkulation, Break-even, Tickets, Pflichten und Fristen."
---

# Events planen und rechnen

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Events wirtschaftlich und rechtlich sauber vorbereiten.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: event, party, veranstaltung, rave, tickets, gäste, break-even, kalkulation, location, gema, genehmigung.

## 3. Wann nicht
-

## 4. Eingaben
- Datum, Gäste, Kosten, Ticketpreise
- Ort, draußen/drinnen, Musik, Alkohol, Jugendliche

## 5. Vorgehen
1. Kalkulation im Event-Rechner (lib/eventmath.js).
2. Pflichten & Fristen (#/pflichten) aus den Eigenschaften erzeugen.
3. Fristen als Aufgaben übernehmen.

## 6. Regeln
- Kassensicht: „Stand jetzt“ nur Ticket-Geld.
- Pflichten-Liste ist Orientierung, keine Rechtsberatung.

## 7. Sicherheit
- Gästelisten nur für Berechtigte.

## 8. Prüfung und Tests
- node --test tests/eventmath.test.mjs, tests/eventduties.test.mjs

## 9. Ergebnis
Kalkulation + Pflichtenliste mit Fristen.

## 10. Zusammenspiel
- Zieht mit: website-compliance
- Ersetzt bzw. fasst zusammen: event-rechner, raveanation, veranstaltung
- Gehört zu: Event

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Regeln unterscheiden sich je Bundesland und Gemeinde – beim Ordnungsamt bestätigen lassen.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
