# Drawing Studio – Architektur

## Überblick

```
drawing-studio/            Quellcode (Vite + React + TypeScript)
  src/core/                reine Logik ohne DOM – von App, Tests und MCP-Server gemeinsam genutzt
    doc.ts                 Dokumentmodell, natives Dateiformat (.nexusdraw), Bereinigung beim Import
    merge.ts               Zusammenführen zweier Stände auf Element-Ebene (Sync)
    structured.ts          Austauschformat „nexus-diagram“ (lesen, prüfen, in Elemente umwandeln)
    dsl.ts                 Text-zu-Diagramm-Schreibweise
    layout.ts              Auto-Layout (unten, rechts, Baum, Mindmap) ohne Überlappungen
    templates.ts           13 Vorlagen
    components.ts          Komponentenbibliothek (29 Bausteine)
    svg.ts, pdf.ts         eigener SVG-Renderer für strukturierte Daten und PDF-Schreiber (ohne Fremdbibliothek)
  src/lib/                 Browser-Anbindung
    localStore.ts          IndexedDB (Zeichnungen, Bibliothek, Einstellungen) – primärer Speicher
    sync.ts                Abgleich IndexedDB ↔ Supabase mit Revisionen und Zusammenführung
    cloud.ts               Backends: SessionBackend (Nexus-Anmeldung), TokenBackend (Schlüssel, Desktop)
    account.ts             Anmeldestatus, Schlüssel verbinden
    scene.ts               Operationen auf der Zeichenfläche (Einfügen, Ausrichten, Ebenen, Seiten, Auto-Layout)
    exporters.ts           PNG/SVG/PDF/nativ/Excalidraw/JSON/Markdown, Zwischenablage
    importing.ts           Import aus Dateien, Text und per Doppelklick (Desktop)
    platform.ts            Web oder Tauri (Dateidialoge, Links öffnen)
    updates.ts             Update-Prüfung der Desktop-App
  src/components/          Oberfläche: Übersicht, Editor, Werkzeugleiste, Eigenschaften, Dialoge, Befehlsmenü …
  public/sw.js             Service Worker (Offline), Precache-Liste wird beim Build eingesetzt
  desktop/src-tauri/       Tauri-v2-Hülle (Rust) für Windows
  mcp/                     MCP-Server für Claude (Node 22, ohne Build)
  tests/                   Vitest (Kernlogik, Sync) und tests/db (Migration + RLS gegen Postgres)
  e2e/                     Playwright (Desktop, iPad quer/hoch, Handy)
draw/                      gebautes Ergebnis für GitHub Pages (npm run build:web)
supabase/migrations/nx_drawing_studio.sql   Tabellen, RLS, Funktionen
```

Die Zeichenfläche ist **Excalidraw 0.18** (MIT). Drawing Studio ersetzt dessen Werkzeugleisten durch eigene
(linke Werkzeugleiste, rechte Eigenschaften, obere Leiste) und erweitert es um Ebenen, Seiten, Vorlagen,
Komponenten, Auto-Layout, strukturierten Export, Sync und Versionen. Jedes Element bleibt ein normales
Excalidraw-Element und damit bearbeitbar.

## Datenfluss beim Speichern

1. Jede Änderung → nach 350 ms Ruhe in IndexedDB (`dirty: true`). Das ist zugleich die Absturz-Wiederherstellung.
2. Ist ein Konto verbunden, lädt `sync.ts` geänderte Zeichnungen hoch: `nx_draw_save(p_base_rev = lokale Revision)`.
3. Server-Revision gleich → gespeichert, neue Revision zurück. Server-Revision neuer → Antwort `conflict` mit Serverstand.
4. Bei Konflikt: `mergeElements` (pro Element gewinnt die höhere `version`, bei Gleichstand die kleinere `versionNonce`),
   Ergebnis wird auf Basis der Server-Revision erneut gespeichert. Gelöschte Elemente bleiben als `isDeleted` erhalten,
   damit auch Löschungen ankommen. Ein älterer Stand überschreibt dadurch nie einen neueren.
5. Danach werden neue/geänderte Zeichnungen anderer Geräte heruntergeladen. Offene Zeichnungen werden live zusammengeführt.
6. Abgleich: beim Start, alle 45 s, bei `online`, beim Zurückkehren zum Tab und 2,5 s nach einer Änderung.

Nur-lokal-Zeichnungen (`localOnly`) und schreibgeschützte (geteilt mit „lesen“) werden nie hochgeladen.

## Anmeldung

Drawing Studio liegt unter derselben Herkunft wie Nexus (`jrn1401.github.io`) und nutzt denselben
Supabase-Sitzungsschlüssel (`cc-auth`) – wer in Nexus angemeldet ist, ist es auch hier. Die Desktop-App hat
eine andere Herkunft und verbindet sich daher über einen **Zugangsschlüssel** (`nxd_…`), den man in der Web-App
unter Einstellungen › Zugangsschlüssel erzeugt (siehe API-Doku).

## Service Worker

Eigener Worker mit Geltungsbereich `draw/` und Cache-Präfix `ds-`. Der Nexus-Worker (`sw.js`, `cc-`) ignoriert
Anfragen unter `draw/` und löscht nur eigene Caches. Vorab gecacht werden nur die Kerndateien (Einstieg, statische
Importe, deutsche Sprache, Schriften, Icons, ~2,6 MB); selten genutzte Teile (Mermaid, andere Sprachen) beim ersten Gebrauch.

## Nexus-Integration

- Navigation: `app.js` (Admin-Navigation „Übersicht“) und `views/workspace.js` (Nutzer-Navigation) verlinken `draw/`.
- Projekte: Zeichnungen können einem Nexus-Projekt (`projects`-Tabelle) zugeordnet werden (`project_id`, `project_name`).
- Design: Nexus und Drawing Studio nutzen dieselben neutralen Farben (Schwarz #0b0b0c, Anthrazit #141416–#222225,
  Grau) mit Bernstein (#e2a65b) als zurückhaltendem Akzent. Blau ist kein Standard mehr; „Violett“ bleibt als
  wählbarer Akzent in Nexus › Darstellung.
