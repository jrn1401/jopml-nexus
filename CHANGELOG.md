# Änderungsprotokoll – JOPML Nexus

Privates Control Center für JOPML und alle weiteren Projekte. Diese Seite enthält nur die Oberfläche –
alle Daten liegen geschützt in Supabase (Row Level Security). Zugriff ausschließlich mit dem hinterlegten Admin-Konto.
Es sind keine geheimen Schlüssel in diesem Repository; der Supabase-anon-Schlüssel in `config.js` ist bewusst öffentlich.

## Nexus-Ausbau (07.12.2026) – kompakt, Module, Design, täglicher Check

- **Kalkulation:** Aufschlüsselung „Ein weiterer Gast mit … bringt“ je Ticketart (Ticket − Gebühr + Bar + Garderobe) und wie viele davon bis zur schwarzen Null fehlen. Gesamtkontingent im Ticket-Shop als eigenes Feld (Kategorien dürfen zusammen mehr sein). Überblick zeigt zuerst „Voraussichtlich“, „Stand jetzt“ heißt jetzt so.
- **Event-Seite kompakt:** Karten füllen Spalten ohne Lücken, lange Listen scrollen in der Karte, erledigte Einträge eingeklappt, leere Bereiche als eine Leiste „Noch leer“, Beschreibung einklappbar. Abrechnung rechnet mit der Kalkulation.
- **Täglicher Event-Check** (jeden Morgen 07:13, ohne KI-Kosten): überfällige Aufgaben, offene UNKLAR-Punkte, Kontingent > Plätze, Verkaufstempo, Notfallkontakt. Dazu „Mit KI gründlich prüfen“.
- **Module:** Jedes Konto wählt, was es nutzt (z. B. „Nur Events“); Rest wird ausgeblendet. Link mit `?nur=events` startet direkt so. Änderbar unter Einstellungen › Funktionen, gespeichert im Konto.
- **Design:** 3 neue Akzentfarben, Ecken (eckig bis sehr rund), Hintergründe (Leuchten, Aurora, Raster, Sunset).
- **Event-Assistent:** „Mehr Fragen“ je Schritt (optional, eingeklappt): Line-up, Kontingent, VIP mit Freigetränken, Freikarten, Garderobe, Getränke-Bezug, Security, Sanitäter, Awareness, Umsatzsteuer, Werbebudget/-kanäle – fließen direkt in die Kalkulation.
- **Fehlerzentrale:** „Alle offenen mit KI prüfen“ (nur Vorschläge, nichts wird automatisch geändert), Link zur Systemprüfung. Eingabefehler (HTTP 400/404/422) zählen nicht mehr als Fehler.

## Kalkulation 2.0 (07.12.2026) – richtig rechnen, sofort sehen

- **Stand jetzt:** Neues Szenario „nur bereits verkaufte Tickets“. Dazu „noch X Tickets bis zur schwarzen Null“ und was jeder weitere Gast im Schnitt bringt.
- **Fehler behoben:**
  - „Ergebnis jetzt“ zog alle geplanten Kosten inkl. Getränke-Einkauf für die volle Gästezahl ab, rechnete aber keinen Bar-Umsatz – das Ergebnis war dadurch viel zu schlecht.
  - „Voraussichtlich“ zählte den Getränke-Einkauf doppelt.
  - Freikarten wurden im Live-Modus vom echten Eventfrog-Umsatz abgezogen.
- **Location-Limit:** Feld „Max. Personen“. Nexus rechnet nie mit mehr Gästen und warnt, wenn die Ticket-Kategorien zusammen mehr Tickets ergeben.
- **Restliche Tickets anteilig verteilen** statt nur der Reihe nach (VIP, Friends, intern verkaufen parallel).
- **Freigetränke je Ticket-Kategorie** (z. B. VIP): diese Gäste kaufen nichts an der Bar, ihre Getränke kosten den Einkaufspreis.
- **Ticket-Gebühren** genau: Prozent + Betrag pro Ticket + MwSt, oder 0 €, wenn die Käufer sie zahlen.
- **Bar ohne versteckten Faktor** möglich (sonst Minimum × 0,75 / Maximum × 1,25).
- **Event-Assistent:** Ticket-Shop, Link/Event-ID und „API-Schlüssel verbinden“ direkt beim Anlegen; Szenarien und Warnungen live.

## Version 3.0 (11.11.2026) – offen für alle Google-Konten

- **Eigener Bereich für jeden:** Wer sich mit Google anmeldet (kein Admin), bekommt eine private Übersicht (`nx_projects`, RLS `owner_id = auth.uid()`): Projekte mit Filtern (Websites, Repos, Events, KI, Datenbanken), Suche, Anheften, manuelles Anlegen, „Mit dir geteilt“, Einstellungen, Datenexport und „Alle meine Daten löschen“.
- **Verbinden-Assistent:** API-Schlüssel (oder einen Text, in dem er steht) einfügen. Der Dienst wird erkannt und geprüft (Netlify, GitHub, Vercel, Supabase, Eventfrog, Groq, Gemini, OpenAI, Anthropic), verschlüsselt im **Supabase Vault** gespeichert und sofort importiert. Danach wird er stündlich abgerufen. Schlüssel sind danach für niemanden mehr lesbar; beim Trennen werden sie gelöscht. Maximal 25 Verbindungen pro Konto.
- **KI-Assistent für alle** (Edge Function `nx-api/ai`): kennt nur die eigenen Projekte und Verbindungen. Auf dem Plattform-Schlüssel gilt ein Limit von 30 Fragen pro Tag; mit eigenem Groq-, Gemini- oder OpenAI-Schlüssel gibt es kein Limit.
- **Stündlicher Auto-Abruf:** `pg_cron` `cc_sync_hourly` (Minute 17) ruft Netlify, Eventfrog und alle Nutzer-Verbindungen ab. Dafür gibt es einen eigenen API-Schlüssel mit Scope `sync`, der im Vault liegt.
- **Rechtsseiten** `#/impressum`, `#/datenschutz` und `#/nutzung` sind öffentlich. Es sind Vorlagen; Name, Anschrift und E-Mail trägt der Admin unter *Einstellungen › Rechtliches* ein. Fehlende Angaben sind orange markiert.
- **Design:** Hell/Dunkel/System, 7 Akzentfarben, kompakte Dichte, 4 Schriftgrößen, „Weniger Bewegung“ (pro Gerät).
- **Admin:** neue Seite „Verbindungen“ mit anonymer Statistik der Nutzerbereiche; in den Einstellungen die Tabs Design, Verbindungen und Rechtliches; Eventfrog „Jetzt abrufen“.
- Admin-Verbindungen werden zusätzlich als Projekte ins Control Center gespiegelt.
