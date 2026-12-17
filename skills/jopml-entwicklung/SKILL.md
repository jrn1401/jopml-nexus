---
name: jopml-entwicklung
description: "Bauen, Ändern und Prüfen von Websites, Web-Apps und Programmen im JOPML-Stil: kleine Schritte, Tests, Entwurfs-PRs."
---

# Entwicklung (Web, App, Software)

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Verlässlich neue Funktionen bauen oder Fehler beheben, ohne Bestehendes zu brechen.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: website, web-app, app, programm, feature, bauen, code, frontend, backend, bug, fehler beheben, react, javascript, typescript.

## 3. Wann nicht
Reine Design-Fragen ohne Code (dann design-system).

## 4. Eingaben
- Ziel der Änderung
- Repo und Branch
- Akzeptanzkriterien

## 5. Vorgehen
1. Code lesen, bestehende Muster finden (z. B. Nexus: views/*.js, lib/hubs.js, sw.js-Version).
2. Bugfix: zuerst einen fehlschlagenden Test schreiben.
3. Kleine Änderung, Linter und Tests lokal ausführen.
4. Entwurfs-PR mit Testbericht.

## 6. Regeln
- Bestehende Bibliotheken und Muster wiederverwenden.
- Keine neue Abhängigkeit ohne Begründung.
- Nexus: jede Änderung an Dateien im Cache → sw.js-Version erhöhen.

## 7. Sicherheit
- Eingaben validieren.
- Keine API-Schlüssel im Browser-Code.

## 8. Prüfung und Tests
- eslint / Biome sauber
- node --test bzw. Vitest grün
- Smoke-Test der Seite

## 9. Ergebnis
Entwurfs-PR mit Beschreibung, Testergebnis und offenen Punkten.

## 10. Zusammenspiel
- Zieht mit: testen-debuggen, sicherheit
- Ersetzt bzw. fasst zusammen: launch-ready-dev, web-entwicklung, app-entwicklung, vibe-coding
- Gehört zu: Entwicklung

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Kann echte Geräte (iPad, Windows-PC) im Cloud-Container nicht testen – dann als „Noch nicht verifiziert“ melden.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
