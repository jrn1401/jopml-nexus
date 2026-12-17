---
name: creator-suite
description: "Arbeit an der Creator Suite (Engine, Studio, Render-Worker, Video, Audio) nach deren CLAUDE.md."
---

# Creator Suite

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Die Creator Suite stabil weiterentwickeln, ohne ihre Architekturregeln zu brechen.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: creator suite, engine, studio, video, remotion, render, schnitt, audio, musik, motion.

## 3. Wann nicht
-

## 4. Eingaben
- ROADMAP.md, CHANGELOG.md, CLAUDE.md der Suite

## 5. Vorgehen
1. CLAUDE.md, ROADMAP, letzte CHANGELOG-Einträge lesen.
2. Dauerbetrieb: pnpm serve (Supervisor) statt Watch-Modus.
3. Änderungen mit Vitest, pnpm check, ADR bei Architekturfragen (Vorgeschlagen).

## 6. Regeln
- Remotion einzige Render-Engine, kein Electron/GSAP/openDAW.
- KI ändert Projekte nur über ChangeProposals.

## 7. Sicherheit
- Dienste nur 127.0.0.1, Studio nur über Nexus/Tailscale.

## 8. Prüfung und Tests
- pnpm check grün

## 9. Ergebnis
PR im Repo jrn1401/creator-suite mit Statusbegriffen.

## 10. Zusammenspiel
- Zieht mit: jopml-entwicklung, testen-debuggen
- Ersetzt bzw. fasst zusammen: creator-suite-nexus, video-trend-studio, creator-studio
- Gehört zu: Medien

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Windows-Verhalten nur auf JARON-DESKTOP2 prüfbar.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
