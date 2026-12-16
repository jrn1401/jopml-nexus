# Nexus Drawing Studio

Zeichen-, Whiteboard-, Workflow- und Diagramm-App von JOPML Nexus. Läuft als Web-App/PWA unter
**https://jrn1401.github.io/jopml-nexus/draw/** (in Nexus: Seitenleiste › Übersicht › „Drawing Studio“),
auf dem iPad als installierbare Safari-App und unter Windows als Desktop-App (Tauri, Setup-.exe).

Weitere Dokumente:
[Architektur](DRAWING_STUDIO_ARCHITECTURE.md) · [Datenbank & API](DRAWING_STUDIO_API.md) ·
[Desktop](DRAWING_STUDIO_DESKTOP.md) · [iPad](DRAWING_STUDIO_IPAD.md) ·
[Claude-Integration](DRAWING_STUDIO_CLAUDE_INTEGRATION.md) · [Fehlerbehebung](DRAWING_STUDIO_TROUBLESHOOTING.md)

## Stand: umgesetzt, vorbereitet, extern nötig

| Bereich | Status |
|---|---|
| Zeichnen (Maus, Finger, Apple Pencil mit Druck), Radierer, Glättung, Farben, Stärke, Deckkraft, Undo/Redo | umgesetzt, E2E-getestet |
| Formen: Rechteck, abgerundet, Kreis, Ellipse, Dreieck, Raute, Linie, Pfeil, Doppelpfeil, Freiform, Text, Notiz, Bild | umgesetzt, E2E-getestet |
| Verbindungen mit Andockpunkten, Pfeilspitzen, Beschriftung; gerade/gebogen/rechtwinklig; folgen beim Verschieben | umgesetzt, E2E-getestet |
| Diagramme: Text/Mermaid → Diagramm, Auto-Layout (unten, rechts, Baum, Mindmap), Ausrichten, Verteilen, Raster, Fangen, Hilfslinien | umgesetzt, Unit + E2E |
| Mehrfachauswahl, Gruppieren, Kopieren/Einfügen, Duplizieren, Ebenen, Sperren, Ausblenden, Reihenfolge | umgesetzt, E2E-getestet |
| Vorlagen (16, mit Vorschaubild) und Komponentenbibliothek (42 Bausteine) plus eigene Bibliothek | umgesetzt, Unit + E2E |
| Overlays: Vorlagen Status-Display, Projekt-Overlay, App-Overlay (Handy) und 14 dunkle Overlay-Bausteine (Status, Ring, Balken, Hinweise, Prozesse, Badges, Knöpfe …) | umgesetzt, Unit + E2E |
| Mindmap-Eingabe: Begriffe tippen, automatische Einordnung (Wörter, Wortstämme, Termine, Beträge, Aufgaben, Fragen, Ideen; gezielt mit „A > B“ / „A: B“; Einrückung), von Hand geänderte Texte/Farben bleiben | umgesetzt, Unit + E2E. Einordnung nach Wörtern und Mustern, nicht nach Bedeutung (keine KI) |
| Ideen-Vault (`#/vault`) als Notizbuch **ohne Obsidian**: Markdown-Notizen mit Vorschau, `[[Wikilinks]]` mit Vorschlägen und Rückverweisen, Schlagwörter, Sammlungen, Schnellsuche (Strg+K), Tagesnotiz (Strg+Alt+D), Vorlagen, Anheften, frühere Fassungen; Wissensgraph wie Graphify (Gruppen, God Nodes, überraschende Verbindungen, Fragen an den Graphen, Pfade, Bericht, Dateien & Code einlesen); automatisches Eintragen aus Mindmaps, Nexus-Projekten, KI-Übergaben, KI-Eingang und Link `#/vault?add=`; Obsidian nur noch optional (ZIP-Export, PC-Ordner) | umgesetzt, Unit + E2E. Ordner-Abgleich nur in Chrome/Edge, sonst Export/Import |
| Schreibprobe (Handschrift für Claude), wie das Artefakt „Schreibprobe – Aufgaben auf dem iPad“: zufällige Aufgaben (Buchstaben, Zahlen, Wörter, Sätze), Pencil mit Druck, Handballen-Schutz, Rückgängig, Seite leeren, Speichern (Gerät + Zeichnung „Schreibprobe“, wird mit Nexus abgeglichen), Export PDF/HTML/PNG und „Für Claude“ (JSON mit Aufgaben und Strichen) | umgesetzt, Unit + E2E (Stift/Finger in iPad-Emulation). **Auf echtem iPad noch nicht geprüft** |
| Erweiterte Farbpalette: 5 Paletten (Nexus & Overlay, Kräftig, Pastell, Dunkel, Neon), eigene Farbe/Hex, zuletzt benutzt; für Fläche, Linie, Text oder neue Formen | umgesetzt, E2E-getestet |
| Autosave lokal (IndexedDB), Absturz-Wiederherstellung, Versionen, Projekte, Vorschaubilder, Übersicht, Suche, Favoriten, Papierkorb | umgesetzt, E2E-getestet |
| Cloud-Sync über Supabase mit Konfliktzusammenführung, Teilen (Personen, Link) | umgesetzt, Unit-getestet (Sync), RLS gegen Postgres getestet, Migration live eingespielt und Rechte live geprüft |
| Export PNG, SVG, PDF, .nexusdraw, Excalidraw, strukturiertes JSON, Markdown; Import, Zwischenablage | umgesetzt, E2E-getestet |
| Offline (Service Worker) | umgesetzt, E2E-getestet |
| iPad: Pencil, Handballen-Schutz, Pinch-Zoom, Hoch-/Querformat, kein Seiten-Zoom | umgesetzt, in Chromium mit iPad-Emulation getestet. **Auf echtem iPad noch nicht geprüft** |
| Windows-Desktop-App (Tauri, NSIS-Setup, Dateizuordnung .nexusdraw) | umgesetzt; Linux-Build lokal gebaut und gestartet. **Windows-Setup wird erst in GitHub Actions gebaut** |
| MCP-Server für Claude (lesen, analysieren, exportieren, optional anlegen) | umgesetzt, Tests + Stdio-Probelauf |
| Auto-Update Desktop | vorbereitet: Update-Hinweis aus GitHub-Releases. Stilles Selbst-Update braucht einen Signaturschlüssel (siehe Desktop-Doku) |
| Code-Signatur Windows | extern nötig: Zertifikat |

## Bedienung in Kürze

- **Neue Zeichnung**: Übersicht › „Neue Zeichnung“ oder „Aus Vorlage“. Dateien über „Importieren“ (.nexusdraw, .excalidraw, JSON); Bilder auch per Drag & Drop auf die Fläche.
- **Werkzeuge**: linke Leiste; weitere Formen, Text-zu-Diagramm, Vorlagen, Komponenten und Bibliothek hinter dem Formen-Knopf.
- **Eigenschaften**: rechte Leiste (Farbe, Füllung, Stärke, Stil, Deckkraft, Schrift, Pfeilart, Position/Größe, Ausrichten, Ebenen, Seiten).
- **Schreibprobe**: Übersicht › „Schreibprobe“ (oder `#/schreibprobe`). Aufgabe oben abschreiben, „Neue Aufgabe“ für die nächste. „Speichern“ legt die Zeichnung „Schreibprobe <Datum>“ an bzw. aktualisiert sie; „Für Claude“ lädt die Proben als JSON herunter, das du Claude geben kannst. Der Stand bleibt auf dem Gerät, auch nach Neuladen.
- **Mindmap-Eingabe**: Formen-Knopf › „Mindmap-Eingabe“ (oder `Strg+K` › „Mindmap“). Thema der Mitte eingeben, dann Begriffe tippen und Enter – sie landen am passenden Ast. `Oberbegriff > Begriff` oder `Oberbegriff: Begriff` ordnet gezielt ein, Umschalt+Enter für mehrere Zeilen, Einrückung = Unterpunkt. Die Vorlage „Mindmap“ lässt sich genauso erweitern. „Anordnen“ ordnet nach Änderungen von Hand neu.
- **Ideen-Vault** (Notizbuch, ohne Obsidian): Übersicht › „Ideen-Vault“ (oder `#/vault`). Gespeichert wird als Zeichnung „Ideen-Vault“ auf dem Gerät und per Nexus-Abgleich in Supabase, also gleich auf PC, iPad (Safari) und Handy.
  - **Eintippen**: unten Idee tippen, Enter – sie landet am passenden Ast (gezielt mit `Ast > Idee`; `#schlagwort` wird Schlagwort und verschwindet aus dem Titel).
  - **Notizen**: Notiz antippen → rechts Markdown (Überschriften, Listen, Aufgaben `- [ ]`, **fett**, Code, Links). `[[` zeigt Vorschläge zum Verknüpfen; in der Vorschau öffnet ein Klick die verlinkte Notiz (oder legt sie an). „Verweist hierher“ zeigt Rückverweise. Status, Sammlung/Ast, Schlagwörter, Anheften, frühere Fassungen (die letzten 5) wiederherstellen.
  - **Links**: Neue Notiz (mit Vorlage: Idee, Projekt, Besprechung, Lernen), Heute (Tagesnotiz, Strg+Alt+D), Angeheftet, Sammlungen, Schlagwörter, Verlauf, Aufräum-Vorschläge. Strg+K sucht oder legt an.
  - **Wissensgraph wie [Graphify](https://github.com/Graphify-Labs/graphify)**: Verbindungen mit Sicherheit (gefunden = Ast, `[[Verweis]]`, Import; vermutet = gleiches Schlagwort, ähnliche Wörter; unsicher), automatische Gruppen (Louvain), Färben nach Gruppen oder Sammlungen. Ansicht „Bericht“: God Nodes, überraschende Verbindungen, Gruppen, vorgeschlagene Fragen und ein Feld für Fragen an den Graphen („Was verbindet X mit Y?“ zeigt den Pfad). „Dateien & Code“ liest Text-, Markdown- und Code-Dateien (oder ganze Ordner) ein: Klassen, Funktionen und Importe werden Notizen und Verbindungen. Alles läuft lokal ohne KI-Kosten.
  - **Automatisch eintragen** (Schalter unten, Standard an): Mindmaps aus anderen Zeichnungen, Nexus-Projekte und KI-Übergaben (wenn angemeldet), der „Ideen-Eingang“ von Claude/ChatGPT/Gemini und der Link `#/vault?add=Text&note=…&from=…` (Menü „Link zum Hinzufügen kopieren“). Nichts wird doppelt angelegt.
  - **Optional Obsidian**: Menü › „Export (Markdown-ZIP)“ mit Markdown, `graph.json`, `GRAPH_REPORT.md` und Wiki; „PC-Ordner abgleichen“ (Chrome/Edge). „Als Mindmap bearbeiten“ öffnet denselben Vault als Zeichnung.
- **Overlays**: Vorlagen › Overlay (Status-Display, Projekt-Overlay, App-Overlay) oder Komponenten › Overlay. Tipp: im hellen Canvas siehst du die echten Farben; der dunkle Canvas stellt Farben umgekehrt dar. Export als PNG/SVG zeigt immer die echten Farben.
- **Farben**: rechte Leiste › Farben – Fläche/Linie/Text wählen, Farbe antippen. Ohne Auswahl gilt die Farbe für neue Formen.
- **Befehlsmenü**: `Strg+K` (Mac `⌘K`) – alle Aktionen per Suche. Tastenkürzel: `?`.
- **Speichern**: automatisch. `Strg+S` legt zusätzlich eine benannte Version an. Status oben links neben dem Titel.
- **Präsentieren**: Seiten (Frames) anlegen, `Alt+P`, Pfeiltasten blättern, `Esc` beendet.
- **Teilen**: angemeldet über Nexus; Personen per E-Mail (lesen/bearbeiten) oder Lese-Link.

## Entwicklung

```bash
cd drawing-studio
npm ci && (cd mcp && npm ci)
npm run dev            # Entwicklungsserver
npm run typecheck && npm run lint && npm test
npx playwright test    # E2E (Desktop, iPad quer/hoch, Handy)
npm run build:web      # baut und veröffentlicht nach ../draw (GitHub Pages)
bash tests/db/run.sh   # Migration + RLS-Tests gegen lokales Postgres (als Nutzer mit createdb-Recht)
```

`draw/` ist das gebaute Ergebnis und wird mit eingecheckt, weil GitHub Pages ohne Build-Schritt ausliefert.
Nach Änderungen in `drawing-studio/src` immer `npm run build:web` ausführen.

CI: `.github/workflows/drawing-studio.yml` (alle Tests inkl. RLS gegen Postgres 16) und
`.github/workflows/drawing-studio-desktop.yml` (Windows-Setup).

## Datenschutz

Keine Bibliotheken oder Schriften von US-CDNs: alles (inkl. Excalidraw-Schriften) liegt unter `draw/`.
Ein Build-Plugin entfernt Excalidraws eingebaute CDN-Adresse, `scripts/publish-web.mjs` bricht ab, falls doch eine
CDN-Adresse im Ergebnis steht. Ohne Anmeldung bleiben Zeichnungen ausschließlich auf dem Gerät.
