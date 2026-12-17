---
name: projekt-doku-sync
description: "Chat-Ergebnisse festhalten: Projekt-Kontext, Artefakte, Docs und Übertragung ins JOPML Nexus."
---

# Projekt-Doku und Übertragung ins Nexus

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Nichts geht verloren: jedes Ergebnis ist später im Nexus auffindbar.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: doku, dokumentation, notiz, zusammenfassung, ins nexus, syncen, steckbrief, bericht.

## 3. Wann nicht
Reine Kurzfragen.

## 4. Eingaben
- Chat-Ergebnisse
- Projekt-Memory

## 5. Vorgehen
1. Chat-Nummer und Log in /areas/projekt-kontext.md.
2. Dokumente als Claude Doc, Seiten als Artefakt.
3. Steckbrief mit nexus-sync (Weg D) ins Nexus, Link nennen.

## 6. Regeln
- Nur echte Angaben, nichts schätzen.

## 7. Sicherheit
- Keine Schlüssel, Kontonummern oder Gesundheitsdaten übertragen.

## 8. Prüfung und Tests
- Link öffnet das Nexus-Projekt

## 9. Ergebnis
Nexus-Link + Doc-Link.

## 10. Zusammenspiel
- Zieht mit: nexus-sync
- Ersetzt bzw. fasst zusammen: projekt-kontext, doku
- Gehört zu: Wissen

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
-

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
