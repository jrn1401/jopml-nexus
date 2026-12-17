---
name: github-deploy
description: "Branches, Entwurfs-PRs, CI-Workflows, GitHub Pages und Edge-Function-Deploys sauber abwickeln."
---

# GitHub, CI und Veröffentlichen

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Änderungen nachvollziehbar und rückgängig machbar ausliefern.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: github, pr, pull request, merge, deploy, veröffentlichen, pages, ci, workflow, release, website, online stellen.

## 3. Wann nicht
-

## 4. Eingaben
- Branch
- Ziel (Pages, Edge Function, Release)

## 5. Vorgehen
1. Branch claude/<thema> bzw. phase-<n>/<thema>.
2. Entwurfs-PR mit Vorlage, CI abwarten.
3. Merge nur auf Wunsch von jrn; bei sw.js-Konflikt höchste Version +1.
4. Edge Functions erst nach Merge deployen und Quelle = main prüfen.

## 6. Regeln
- check.yml nie per Text-Konkatenation zusammenführen.
- Kein Force-Push auf fremde Branches.

## 7. Sicherheit
- Actions per Commit-SHA pinnen.
- Secrets nur in GitHub Secrets.

## 8. Prüfung und Tests
- CI grün
- Seite nach Deploy erreichbar (Smoke)

## 9. Ergebnis
PR-Link, CI-Stand, Deploy-Stand.

## 10. Zusammenspiel
- Zieht mit: –
- Ersetzt bzw. fasst zusammen: deploy, ci-cd, release
- Gehört zu: Betrieb

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Tags und Releases kann Claude im Container nicht pushen.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
