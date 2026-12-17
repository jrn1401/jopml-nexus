---
name: testen-debuggen
description: "Fehler reproduzieren, Ursache finden, Test schreiben, beheben – und ehrlich berichten, was getestet ist."
---

# Testen und Debuggen

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Fehler an der Ursache beheben statt Symptome zu verstecken.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: test, testen, debug, fehler, absturz, crash, geht nicht, kaputt, ci, rot.

## 3. Wann nicht
-

## 4. Eingaben
- Fehlermeldung, Log oder Schritte
- betroffener Commit

## 5. Vorgehen
1. Reproduzieren (lokal, Test oder Log).
2. Eingrenzen: seit wann, welcher Teil.
3. Fehlschlagenden Test schreiben, beheben, Test grün.
4. Nur die fehlgeschlagenen Tests wiederholen, bis sie grün sind.

## 6. Regeln
- Tests nie löschen oder überspringen, um grün zu werden.
- Umgebungsfehler (z. B. fehlendes Netz im Container) als solche benennen.

## 7. Sicherheit
- Logs vor dem Teilen von Schlüsseln befreien.

## 8. Prüfung und Tests
- Test schlägt vor dem Fix fehl und danach nicht mehr

## 9. Ergebnis
Ursache, Fix, Testnachweis.

## 10. Zusammenspiel
- Zieht mit: –
- Ersetzt bzw. fasst zusammen: debugging, qa, testing
- Gehört zu: Entwicklung

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Hardware-Fehler (Display, GPU) nur mit Messwerten vom Gerät.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
