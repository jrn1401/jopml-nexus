---
name: automatisierung
description: "Wiederkehrende Abläufe als Nexus-Automatisierung (Auslöser → Aktionen) oder Makro im JOPML-Launcher bauen."
---

# Automatisierungen und Makros

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Routine abgeben, ohne die Kontrolle zu verlieren.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: automatisierung, automation, makro, workflow, jeden tag, jede woche, erinnerung, zeitplan, wenn dann, launcher.

## 3. Wann nicht
Einmalige Aufgaben.

## 4. Eingaben
- Auslöser (Zeitplan, manuell)
- Aktionen
- Empfänger

## 5. Vorgehen
1. In Nexus › Erweitern › Automatisierungen anlegen.
2. Nur erlaubte Aktionen: Benachrichtigung, Aufgabe anlegen.
3. Erst manuell testen, dann Zeitplan aktivieren.
4. PC-Makros nur im JOPML-Launcher mit festen Befehlen.

## 6. Regeln
- Keine Shell-Befehle aus KI-Texten.
- Max. 20 Automatisierungen pro Konto, kürzester Takt 15 Minuten.

## 7. Sicherheit
- Automatisierungen laufen nur mit den Rechten ihres Besitzers.

## 8. Prüfung und Tests
- Probelauf erzeugt den erwarteten Eintrag in nx_automation_runs

## 9. Ergebnis
Automatisierung mit Zeitplan und letztem Lauf.

## 10. Zusammenspiel
- Zieht mit: sicherheit
- Ersetzt bzw. fasst zusammen: makro-launcher, workflows, zapier
- Gehört zu: Automatisierung

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Keine Webhooks nach außen (noch nicht freigegeben).

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
