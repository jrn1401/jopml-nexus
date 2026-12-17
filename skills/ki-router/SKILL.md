---
name: ki-router
description: "Wählt Modell und Weg (Cloud, eigener PC, Oracle, KI-Netz) passend zu Aufgabe, Kosten und Datenschutz."
---

# KI-Netz und Modellwahl

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Jede KI-Anfrage landet beim günstigsten passenden Modell, ohne Daten unnötig herauszugeben.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: ki, modell, ollama, llm, ki-netz, gpu, lokal, claude, chatgpt, gemini, tokens, kosten.

## 3. Wann nicht
-

## 4. Eingaben
- Aufgabe
- Vertraulichkeit
- verfügbare Rechner (nx_ai_workers)

## 5. Vorgehen
1. Vertraulich → nur eigene PCs oder Oracle-Tresor.
2. Klein/schnell → lokales Modell, groß → Cloud mit eigenem Schlüssel.
3. Bei Cloud-Limit Fallback auf kinetz:-Modelle.
4. Community-PCs nur für Besitzer- oder „Teilen“-Jobs.

## 6. Regeln
- Keine Account-Rotation oder Session-Sharing, um Limits zu umgehen.
- Gaming hat Vorrang: Rechner pausiert, wenn gespielt wird.

## 7. Sicherheit
- API-Schlüssel nie an fremde Rechner geben.

## 8. Prüfung und Tests
- Job erscheint in nx_ai_jobs mit passendem Worker

## 9. Ergebnis
Gewählter Weg mit Begründung.

## 10. Zusammenspiel
- Zieht mit: –
- Ersetzt bzw. fasst zusammen: ki-netz, model-router, ai-routing
- Gehört zu: KI

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Leistung kleiner Modelle (GTX 1060, Oracle 2 OCPU) ist begrenzt.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
