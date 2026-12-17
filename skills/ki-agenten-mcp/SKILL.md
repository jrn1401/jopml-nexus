---
name: ki-agenten-mcp
description: "Claude, ChatGPT und Gemini per KI-Link, MCP-Server oder Agenten-Schlüssel an Nexus anbinden und Arbeit sauber übergeben."
---

# KI-Agenten, MCP und Übergaben

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
KIs bekommen genau die Rechte, die sie brauchen, und Arbeit geht bei Kontextende nicht verloren.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: mcp, agent, ki-link, übergabe, handoff, claude code, connector, nxg_, nxm_.

## 3. Wann nicht
-

## 4. Eingaben
- Welche KI
- lesen oder schreiben
- Laufzeit des Schlüssels

## 5. Vorgehen
1. KI-Link (#/ki-link) oder tools/nexus-mcp einrichten.
2. Rechte: standardmäßig nur lesen, Schreiben ausdrücklich.
3. Übergaben über nx_ai_handoffs (nexus_agent.py handoff put|take|done).

## 6. Regeln
- Agenten führen nur Manifest-Befehle aus.

## 7. Sicherheit
- Schlüssel max. 90 Tage, widerrufbar.

## 8. Prüfung und Tests
- Zugriff mit Test-Link geprüft

## 9. Ergebnis
Eingerichteter Link/Schlüssel, Rechte, Ablaufdatum.

## 10. Zusammenspiel
- Zieht mit: sicherheit
- Ersetzt bzw. fasst zusammen: mcp, agenten, claude-handoff
- Gehört zu: KI

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
ChatGPT braucht Remote-MCP; OAuth ist nicht gebaut.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
