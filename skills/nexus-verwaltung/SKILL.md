---
name: nexus-verwaltung
description: "Module, Reiter, Nutzer, Tarife, Apps, Skills und Plugins im Nexus einrichten und pflegen."
---

# Nexus verwalten

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Nexus übersichtlich halten: wenige Module, alles für alle, Admin geschützt.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: nexus, modul, reiter, menü, nutzer, tarif, app-center, skill-center, plugin, erweitern.

## 3. Wann nicht
-

## 4. Eingaben
- lib/hubs.js (ADMIN_HUBS, USER_HUBS)
- catalog/*.json

## 5. Vorgehen
1. Neue Seite = Reiter in einem Modul (ADMIN_HUBS und USER_HUBS).
2. Route in app.js (Admin) und views/workspace.js (Nutzer).
3. Apps/Skills/Plugins nur über catalog/*.json mit gültigem Manifest.

## 6. Regeln
- Keine neuen Menüpunkte außerhalb der Module.

## 7. Sicherheit
- Plugins nur mit erteilten Rechten.

## 8. Prüfung und Tests
- tests/catalog.test.mjs grün

## 9. Ergebnis
PR mit neuer Seite oder neuem Katalogeintrag.

## 10. Zusammenspiel
- Zieht mit: jopml-entwicklung
- Ersetzt bzw. fasst zusammen: nexus-admin, app-center, skill-center, plugin-center
- Gehört zu: Steuerung

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
-

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
