---
name: supabase-rls
description: "Tabellen, Migrationen, RPCs und Row-Level-Security für Nexus (Supabase) sicher planen, lokal testen und nur mit Freigabe live einspielen."
---

# Supabase, Datenbank und RLS

<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version 1.0.0 -->

## 1. Zweck
Datenmodell ändern, ohne Daten zu verlieren oder fremde Daten sichtbar zu machen.

## 2. Wann verwenden
Bei Aufträgen mit Wörtern wie: supabase, datenbank, tabelle, migration, rls, sql, postgres, rpc, edge function, cron.

## 3. Wann nicht
Creator-Suite-Datenbank (Drizzle-Migrationen, eigener Ablauf in deren CLAUDE.md).

## 4. Eingaben
- Ziel-Tabellen
- Wer darf lesen/schreiben
- bestehende Migrationen in supabase/migrations

## 5. Vorgehen
1. Bestehende Tabellen und Policies lesen (information_schema, pg_policies).
2. Migration mehrfach ausführbar schreiben (if not exists, create or replace).
3. RLS an, owner_id = auth.uid(), revoke all von anon/authenticated, nur nötige Rechte zurückgeben.
4. Lokal gegen PostgreSQL mit supabase/tests/*_stub.sql testen.
5. Live nur nach Freigabekarte, danach live prüfen.

## 6. Regeln
- Destruktive Migrationen nur mit ausdrücklicher Freigabe.
- Supabase vergibt ALL inkl. TRUNCATE – immer gezielt revoke.

## 7. Sicherheit
- security definer nur mit set search_path = ''.
- Nie service_role-Schlüssel im Frontend.

## 8. Prüfung und Tests
- SQL-Test grün
- get_advisors ohne neue Warnungen

## 9. Ergebnis
Migration + Test im PR, Live-Status ausdrücklich genannt.

## 10. Zusammenspiel
- Zieht mit: sicherheit
- Ersetzt bzw. fasst zusammen: datenbank, postgres, migrationen
- Gehört zu: Daten

## 11. Statusbegriffe
Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.
Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.

## 12. Grenzen
Claude im Cloud-Container erreicht *.supabase.co nur über den Supabase-MCP.

## 13. Pflege
Version 1.0.0. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).
