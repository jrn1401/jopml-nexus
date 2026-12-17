---
name: gaming
description: "Spiele, Spielzeiten und das Zusammenspiel mit dem KI-Netz (Pause beim Spielen) im Nexus verwalten."
---

# Gaming

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Spielen hat Vorrang: KI-Aufgaben stören das Spiel nicht.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: gaming, spiel, spielen, roblox, minecraft, fortnite, steam, zocken, gpu belegt.

## 3. Wann nicht
-

## 4. Eingaben
- Spiele-Liste
- PC mit KI-Netz-Worker

## 5. Vorgehen
1. Spiele in Nexus › Gaming eintragen.
2. Spiele-Liste und Grenzen als ~/.ki-netz/games.txt und limits.json auf den PC.
3. Worker pausiert automatisch, solange ein Spiel läuft (agent/gaming_guard.py).

## 6. Regeln
- Keine Cheats, Bots oder Umgehung von Anti-Cheat.
- Keine Account-Weitergabe.

## 7. Sicherheit
- Worker liest nur Prozessnamen, keine Spielinhalte.

## 8. Prüfung und Tests
- python3 -m unittest agent/test_gaming_guard.py

## 9. Ergebnis
Spiele-Liste, Pausen-Status je PC.

## 10. Zusammenspiel
- Zieht mit: ki-router
- Ersetzt bzw. fasst zusammen: games, zocken
- Gehört zu: Gaming

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
GPU-Erkennung nur mit nvidia-smi (NVIDIA).

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
