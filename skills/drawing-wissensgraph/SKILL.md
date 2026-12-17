---
name: drawing-wissensgraph
description: "Zeichnungen, Mindmaps, Ideen-Vault und Wissensgraph (wie Graphify) lesen, ergänzen und auswerten."
---

# Drawing Studio, Ideen-Vault, Wissensgraph

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Ideen aus Zeichnungen auffindbar machen und in Arbeit überführen.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: zeichnung, mindmap, drawing, excalidraw, vault, idee, ideen, graph, graphify, notiz.

## 3. Wann nicht
-

## 4. Eingaben
- Zeichnung in nx_drawings
- Ideen-Eingang

## 5. Vorgehen
1. Zeichnung lesen (elements[].text, Pfeil-Bindings).
2. Neue Ideen nur über die Zeichnung „Ideen-Eingang …“ schreiben.
3. Stand in lib/ideas.js pflegen.

## 6. Regeln
- KIs schreiben nie direkt in den Vault.

## 7. Sicherheit
- Fremde Zeichnungen nur mit Freigabe.

## 8. Prüfung und Tests
- Vault übernimmt die Idee

## 9. Ergebnis
Ideenliste mit Stand und Link.

## 10. Zusammenspiel
- Zieht mit: –
- Ersetzt bzw. fasst zusammen: graphify, mindmap, ideen-vault
- Gehört zu: Wissen

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Handschrift wird nicht erkannt, nur Textelemente.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
