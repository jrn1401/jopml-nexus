---
name: homelab-infra
description: "Server, PCs, Raspberry Pi, Docker-Stacks, Tailscale und Backups im Homelab planen und einrichten."
---

# Homelab und Infrastruktur

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Dienste dauerhaft, sicher und mit Backup betreiben.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: homelab, server, docker, tailscale, raspberry, pi, backup, restic, vaultwarden, immich, selbst hosten, oracle, vm.

## 3. Wann nicht
Reine KI-Modellfragen (dann ki-router).

## 4. Eingaben
- Gerät und Hardware
- gewünschte Dienste
- Homelab-Kit (jrn1401/homelab-kit)

## 5. Vorgehen
1. Rolle des Geräts bestimmen (server, ai-node, pc, pi).
2. Stack aus dem Homelab-Kit wählen, Ports nur 127.0.0.1.
3. Zugang über Tailscale, Backup einrichten und Wiederherstellung testen.
4. Gerät als App in Nexus › Apps verbinden.

## 6. Regeln
- Empfohlene Reihenfolge: Vaultwarden → SearXNG → Beszel → Immich/OpenCloud → Gitea → Coolify.
- Dienste mit 80/443 auf eigene Maschine.

## 7. Sicherheit
- Keine Port-Freigaben am Router ohne Entscheidung von jrn.

## 8. Prüfung und Tests
- docker compose config gültig
- Backup-Restore einmal geprobt

## 9. Ergebnis
Anleitung + Stack-Dateien + Status je Dienst.

## 10. Zusammenspiel
- Zieht mit: sicherheit
- Ersetzt bzw. fasst zusammen: homelab-dienste, homelab-knoten, self-hosting
- Gehört zu: Betrieb

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Kann Geräte nur über Remote-Sitzung oder Anleitung erreichen.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
