# Änderungsprotokoll – JOPML Nexus

Privates Control Center für JOPML und alle weiteren Projekte. Diese Seite enthält nur die Oberfläche –
alle Daten liegen geschützt in Supabase (Row Level Security). Zugriff ausschließlich mit dem hinterlegten Admin-Konto.
Es sind keine geheimen Schlüssel in diesem Repository; der Supabase-anon-Schlüssel in `config.js` ist bewusst öffentlich.

## Erweitern: Apps, Skills, Plugins, Automatisierungen, Gaming, Event-Pflichten (17.12.2026)

- **Neues Modul „Erweitern“** (Admin und alle Nutzer): Reiter „Apps · Skills · Plugins“ (#/erweitern), „Automatisierungen“ (#/automationen), „Gaming“ (#/gaming).
- **Einheitliches Manifest** in `catalog/apps.json`, `catalog/plugins.json`, `catalog/skills.json`; Prüfung `lib/catalog.js` (`validateManifest`, `validateCatalog`). Plugins und Apps fragen jedes Recht einzeln ab, sensible Rechte sind markiert – nie automatischer Zugriff auf alle Daten.
- **18 neue Skills mit gleichem Aufbau (13 Abschnitte)** aus einer Quelle: `catalog/skills.json` → `python3 tools/catalog/build.py` erzeugt `skills/<id>/SKILL.md` und ZIP. Alte Skill-Namen (launch-ready-dev, homelab-dienste, homelab-knoten, creator-suite-nexus, video-trend-studio …) sind als Aliase zugeordnet. **Skill-Finder**: Auftrag eingeben → passende Skills (z. B. „Website für Event“ → Entwicklung, Design, Event, Sicherheit, Deploy, Recht).
- **Automatisierungen**: täglich, wöchentlich, alle X Minuten (ab 15) oder von Hand; Aktionen nur „Benachrichtigung an mich“ und „Aufgabe für mich“. Migration `supabase/migrations/nx_extensions.sql` (+ `supabase/tests/run-extensions.sh`), Cron `nx_automation_5m`, max. 20 pro Konto, „Jetzt“ höchstens 1×/Minute. **Noch nicht live** – bis dahin zeigt die Seite einen Hinweis.
- **Gaming**: Spiele-Liste, Status der eigenen KI-Netz-PCs, fertige `games.txt`/`limits.json`. Der Worker (`agent/gaming_guard.py`) nimmt keine Aufgaben an, solange ein Spiel läuft, die GPU stark belegt ist oder `~/.ki-netz/pause` existiert, und entlädt dann die Modelle.
- **Pflichten & Fristen** (#/pflichten, Modul Planen): aus Eigenschaften des Events (Gäste, Musik, Alkohol, Jugendliche, draußen, nach 22 Uhr, Pyro …) eine Checkliste mit Fälligkeiten (GEMA, Gestattung, Versicherung, Jugendschutz, Versammlungsstätte, Sicherheitskonzept, Lärm, Datenschutz, KSK …) – als Aufgaben übernehmbar. Orientierung, keine Rechtsberatung.
- CI-Job `erweitern`; Service Worker `cc-v134`.

## KI-Netz für alle (16.12.2026)

- **Zugang nur mit Mitgliedschaft** – für KI-Netz und Creator Suite. Mitglied wird man per Zugangsschlüssel von jrn (Stufe „Freund“: Rechenleistung kostenlos, 200 Anfragen/Tag) oder mit „Kostenlos beitreten“ (Stufe „Basis“, 20/Tag). Stufe „Abo“ ist vorgesehen, Bezahlung kommt später. Einlösen stuft von Basis auf Freund hoch.
- **Eigene PCs für alle:** „PC hinzufügen“ erzeugt ein eigenes Token und zeigt das Setup für Windows und Linux (lädt den Worker von der Nexus-Seite, kein Repo nötig). Jeder aktive eigene PC gibt +100 Anfragen am Tag (höchstens 3).
- **Datenschutz:** PCs anderer Mitglieder („Community“) bekommen nur Aufgaben ihres Besitzers oder von Personen, die „Teilen“ einschalten. Vertrauenswürdig sind nur Admin-PCs (auch für den Tresor).
- **Live-Tracker** des Creator-Suite-PCs (CPU, RAM, GPU-Last, Watt, Temperatur, Grafikspeicher) mit Verlauf (2 h), aktualisiert alle 20 s.
- Admin: Mitglieder zeigen Stufe und PCs, Knopf „Zu Freund/Zu Basis“; Rechenknoten zeigen Community-PCs mit Besitzer.
- Migration `supabase/migrations/nx_ai_public.sql` (+ Tests `supabase/tests/nx_ai_public.test.sql`).
- **KI-Studio nutzt das KI-Netz:** Modelle „KI-Netz · …“ wählbar; ist die Cloud-KI am Limit, übernimmt automatisch das KI-Netz (größtes Modell zuerst).
- **Übergabe zwischen KIs (Arbeitsprotokoll):** Ist Claude, Gemini oder ChatGPT am Limit, wird der Stand gespeichert (Aufgabe, erledigt, nächster Schritt, Dateien, Repo/Branch). Karte „Übergaben“ in der Übersicht mit „Weiter-Prompt kopieren“, „Im KI-Netz weitermachen“ (Creator-Suite-KI), „Fortschreiben“, „Erledigt“. Für Claude Code: `nexus_agent.py handoff put|list|take|done`. Migration `nx_ai_handoff.sql` (+ Tests), erledigte Übergaben werden nach 90 Tagen gelöscht.

## Wenige Module statt langer Menüs (15.12.2026)

- Seitenleiste (Admin) nur noch 7 Module: Start, Planen, KI, Online & Teilen, Geräte & Server, Schlüssel & Apps, Verwaltung. Unterseiten als Reiter oben (lib/hubs.js); alte Adressen bleiben gültig, Nexus merkt sich den zuletzt offenen Reiter.
- Nutzerbereich ebenso gebündelt (Start, Planen, KI, Online & Teilen, Schlüssel & Apps, Hilfe) – neu für alle: Apps (App-Zentrale) und KI-Netz · Creator Suite.
- API-Schlüssel: beliebig viele, auch mehrere pro Anbieter; Knopf „Einfügen“ fürs iPad. nx-api nutzt alle eigenen KI-Schlüssel und wechselt automatisch, wenn einer am Limit ist (Server-Code im Repo, Deploy separat).
- Fehlermeldungen in verständlichem Deutsch, mit Knopf „Mit KI beheben“ (Hinweis unten und auf Fehlerseiten).
- Smoke-Test prüft Admin- und Nutzer-Module mit gespieltem Server.

## KI-Netz · Creator Suite zusammengeführt (15.12.2026)

- Ein Menüpunkt „KI-Netz · Creator Suite“ (`#/kinetz`, alt auch `#/creator`) statt getrennt „Creator Suite“ und „KI-Netz“. Die Creator Suite selbst bleibt, wie sie programmiert ist.
- Reiter **Übersicht**: alles wie bisher beim KI-Netz (Rechner, Warteschlange, Zugangsschlüssel, Mitglieder, letzte Anfragen, Agenten-Schlüssel) plus Karte „Creator Suite“ mit Engine-Status aus der App-Zentrale und den letzten Notizen von Claude/Claude Code.
- Reiter **Creator Suite**: das Studio (studio/) direkt in Nexus; oben rechts „Creator Suite öffnen“ fürs ganze Fenster. Reiter **Anmeldung**: Weg vom Zugangsschlüssel über Google-Login bis ins Studio.
- Studio neu gebaut (Creator Suite, Branch claude/nexus-login): übernimmt die Nexus-Anmeldung automatisch (nur Access-Token) und hat „Zurück zu Nexus · KI-Netz“. KI-Chat (ki.html) verlinkt Nexus-KI-Netz und Creator Suite.
- CSP: `frame-src` erlaubt ausdrücklich `'self'` (Studio-Einbettung).

## Drawing Studio: Fix Absturz der Übersicht (15.12.2026)

- „Cannot read properties of null (reading 'projectName')“: Der Browser lieferte für einen Eintrag im Gerätespeicher (IndexedDB) nur `null`, wahrscheinlich nach dem Server-Ausfall bzw. einem Browser-Absturz. Solche Einträge werden jetzt übersprungen, und der nächste Abgleich lädt die Zeichnung neu vom Server. Tests: tests/sync.test.ts, e2e/robust.spec.ts.

## Drawing Studio: Schreibprobe (13.12.2026)

- Neue Seite „Schreibprobe“ (aus dem Artefakt „Schreibprobe – Aufgaben auf dem iPad“): zufällige Schreibaufgaben, Pencil mit Druck und Handballen-Schutz, Speichern als Zeichnung (Nexus-Abgleich), Export PDF, HTML, PNG und „Für Claude“ (JSON). PDF ohne CDN-Bibliothek.

## Claude-Status-Display (13.12.2026)

- **`claude-display/`**: kleines Status-Display für Claude Code nach Skizze (Status, Kontingent 5 h/7 Tage, Hinweise, laufende Sitzungen, Fortschritt in Prozent). Web-Anzeige unter `claude-display/` (auch für altes Handy/Tablet), Firmware für das ESP32 „Cheap Yellow Display“ unter `claude-display/firmware/cyd`.
- **`nexus-claude-status.mjs`**: Statuszeile + Hooks für Claude Code, schickt den Gesamtstatus als Heartbeat an die App-Zentrale.
- **App-Zentrale:** neuer **Display-Schlüssel** (Recht `display`, nur lesen) und Endpunkt `GET nx-apps/status`. Migration `supabase/migrations/nx_claude_display.sql`; die Rotation des Verbindungsschlüssels lässt Display-Schlüssel unberührt.

## Drawing Studio: Overlays, Mindmap-Eingabe, mehr Farben (13.12.2026)

- Overlays: drei Vorlagen (Status-Display, Projekt-Overlay, App-Overlay) und 14 dunkle Overlay-Bausteine.
- Mindmap-Eingabe: Begriffe tippen, sie werden automatisch am passenden Ast eingeordnet.
- Erweiterte Farbpalette mit fünf Paletten, eigener Farbe und zuletzt benutzten Farben.
- Eingefügte Texte werden auf ihre echte Breite gebracht (vorher teils abgeschnitten).

## Drawing Studio: Vorschaubilder (13.12.2026)

- Vorlagen und Komponenten zeigen jetzt ein kleines Vorschaubild, das aus der Vorlage selbst gezeichnet wird.
- Behoben: Die Vorlage „App-Wireframe“ ließ sich nicht einfügen (Pfeile an Seiten-Rahmen).

## Drawing Studio & neues Design (12.12.2026)

- **Nexus Drawing Studio** unter `draw/` (Quellcode `drawing-studio/`): Zeichen-, Whiteboard- und Diagramm-App mit Stift/Druck, Handballen-Schutz, allen Grundformen, verbundenen Pfeilen (gerade, gebogen, rechtwinklig), Text-/Mermaid-zu-Diagramm, Auto-Layout, Ebenen, Seiten, Präsentationsmodus, 13 Vorlagen, 29 Komponenten, Befehlsmenü und Tastenkürzeln.
- **Speichern:** lokal zuerst (IndexedDB, offline), Versionen, Papierkorb, Projekte; Sync mit Revisionsprüfung und Zusammenführung, Teilen per Person oder Lese-Link. Datenbank: `supabase/migrations/nx_drawing_studio.sql` (RLS, Tests unter `drawing-studio/tests/db`).
- **Claude:** strukturiertes Format `nexus-diagram`, „Für Claude kopieren“, MCP-Server (`drawing-studio/mcp`) mit Zugangsschlüsseln (`nxd_…`), standardmäßig nur lesend.
- **Windows-App** (Tauri, Setup per GitHub Actions) mit Dateizuordnung `.nexusdraw` und Sicherung in „Dokumente“.
- **Neues Nexus-Design:** tiefes Schwarz, Anthrazit und Grautöne, Bernstein als dezenter Akzent statt Blau/Violett (Violett bleibt wählbar). Neue Icons.

## App-Zentrale (10.12.2026)

- **Neue Seite „Apps“** (`#/apps`): alle eigenen Apps (Creator Suite, Makro-Launcher, künftige Apps) mit Status, Heartbeat, Kennzahlen samt Verlauf, Prozessen, Logs, Daten und Befehlen.
- **Verbindungsschlüssel pro App** (`nxk_…`): nur als Hash gespeichert, Rechte wählbar, widerrufbar, Rotation mit Übergangszeit, Notaus. Sitzungs-Tokens (`nxa_…`, 24 h) erneuern sich selbst; der Verbindungsschlüssel rotiert alle 30 Tage, wenn die App ihn speichern darf.
- **Kalibrieren:** Beim Start meldet die App, was sie kann (Befehle mit Parametern, Kennzahlen, Daten). Nexus baut daraus die Steuerung.
- **Einbau:** fertiger Prompt für Claude Code, Code für JavaScript und Python, `.env`, curl-Test. SDKs ohne Abhängigkeiten unter `sdk/`.
- Backend: Tabellen `nx_apps`, `nx_app_keys`, `nx_app_metrics`, `nx_app_logs`, `nx_app_data`, `nx_app_commands` (RLS), RPCs `nx_app_*`, Edge Function `nx-apps`, Pflege-Job `nx_apps_5m`. Quellen unter `supabase/`.

## Rechnung & Formular ausgebaut (07.12.2026)

- **Alle Szenarien im Vergleich:** Tabelle Stand jetzt · Minimum · Durchschnitt · Maximum · Tempo-Prognose · Ausverkauft – Zeile für Zeile (Ticket-Umsatz, Gebühren, Bar, Einkauf, Garderobe, Fixkosten, Ergebnis, pro Gast).
- **Stellschrauben:** Schieberegler für Gäste, Bar-Verbrauch, Garderobe-Nutzung und Aufschlag auf Restkarten – Ergebnis und Unterschied sofort.
- **KI: Hebel finden:** Die KI schlägt Maßnahmen vor, Nexus rechnet jede selbst mit deiner Kalkulation nach (die KI rechnet nicht).
- **Event-Formular:** neue Gruppe „0 · Überblick & Rechnung (live)“ mit Kosten- und Einnahmen-Tabelle samt Herkunft jeder Zahl und dem Szenario-Vergleich; neue Gruppe „Organisation & Location“ (Aufbau/Abbau, Ansprechperson, Kaution, zulässige Personenzahl, Raucherbereich, Barrierefreiheit, Anfahrt, Lieferung, Lärm).
- **Eigene Programme verbinden:** „Eigenes Programm oder beliebiger Dienst“ im Verbinden-Dialog – Name + Schlüssel, optional Status-URL, die stündlich geprüft wird.
- **Mehr Event-Recht (Berlin + bundesweit):** Versammlungsstätten ab 200 Besuchern, Besucher pro m², Sicherheitskonzept, Rauchverbot in Clubs, Nachtruhe, Helfer unter 18 nur bis 20 Uhr, Security § 34a, kein Widerruf bei Tickets, Endpreise – im Rechts-Check und als Wortlaut.

## Szenarien & eigene Schlüssel (07.12.2026)

- **Was wäre wenn:** Schieberegler für die Gästezahl (von „Stand jetzt“ bis ausverkauft) – Ergebnis mit Tickets, Bar, Garderobe und Kosten sofort; Schnellwahl „Prognose nach Tempo“ und „Ausverkauft“.
- **Möglicher Umsatz je Kategorie:** Live-Tabelle zeigt Ø je Ticket, Preis jetzt und „Möglich, wenn ausverkauft“ (z. B. VIP 20 × 60 € = 1.200 €) plus Summe.
- **Ticketpreis bei Sammelbestellungen korrigiert:** 2 Tickets in einer Bestellung werden nicht mehr als 32 €-Ticket gezählt (Live-Preis und Eventfrog-Import teilen durch die Anzahl). Kategorien zeigen „Ø … pro Ticket“ statt 0,00 €.
- **Jeder beliebige API-Schlüssel:** Unbekannte Dienste (Stripe, Hugging Face, Replicate, OpenRouter …) werden für alle Konten verschlüsselt im Vault gespeichert – Name eingeben, „Verbinden“. Kein stündlicher Fehler mehr für solche Schlüssel.
- **Mehr Recht:** 11 weitere Normen im amtlichen Wortlaut (Zitierfest): Kleinunternehmer § 19 UStG, 19 % § 12 UStG, Gestattung § 12 GastG, Security § 34a GewO, Nachtruhe Jugendliche § 14 JArbSchG, kein Widerruf bei Event-Tickets § 312g BGB, Gesamtpreise § 3 PAngV, öffentliche Wiedergabe § 15 UrhG, Einwilligung Art. 7 und AVV Art. 28 DSGVO, Impressum § 18 MStV.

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
