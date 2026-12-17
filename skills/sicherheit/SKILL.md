---
name: sicherheit
description: "Prüft und härtet Änderungen: Geheimnisse, Rechte, offene Ports, Fremdzugriffe, Datenschutz."
---

# Sicherheit und Datenschutz

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Sicherstellen, dass keine Daten oder Schlüssel nach außen gelangen und niemand mehr Rechte bekommt als nötig.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: sicherheit, security, datenschutz, dsgvo, passwort, token, schlüssel, key, port, angriff, ddos, login.

## 3. Wann nicht
-

## 4. Eingaben
- Diff oder Konzept
- betroffene Dienste und Ports

## 5. Vorgehen
1. Diff nach Geheimnissen durchsuchen.
2. Rechte prüfen: wer sieht welche Daten (RLS, Rollen, Admin).
3. Dienste binden an 127.0.0.1, Fernzugriff nur über Tailscale.
4. Fremde Rechner (Community-PCs) bekommen nie API-Schlüssel oder fremde Dateien.

## 6. Regeln
- Plugins und Apps bekommen nur ausdrücklich erteilte Rechte.
- Keine automatische Freigabe sensibler Dateien.

## 7. Sicherheit
- Schlüssel nur gehasht speichern, Klartext nur einmal anzeigen.
- Tokens rotieren, wenn sie in Chats standen.

## 8. Prüfung und Tests
- Kein Treffer für Schlüssel-Muster im Diff
- Ports nur 127.0.0.1

## 9. Ergebnis
Liste der Befunde nach Schwere mit konkreter Behebung.

## 10. Zusammenspiel
- Zieht mit: –
- Ersetzt bzw. fasst zusammen: security-review, datenschutz, haertung
- Gehört zu: Sicherheit

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Ersetzt keinen professionellen Penetrationstest.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
