# Drawing Studio – Claude-Integration

Drei Wege, wie Claude Zeichnungen lesen und erzeugen kann – vom einfachsten zum mächtigsten:

1. **Kopieren & Einfügen** (ohne Einrichtung)
2. **Dateien** (Export/Import im strukturierten Format)
3. **MCP-Server** (Claude Desktop / Claude Code greift direkt auf Zeichnungen zu)

## 1. Kopieren & Einfügen

- **Zeichnung → Claude:** Export › „Für Claude kopieren“ legt Gliederung + strukturiertes JSON in die Zwischenablage.
  In den Chat einfügen. Alternativ „Markdown“ als Datei herunterladen.
- **Claude → Zeichnung:** Claude bitten, ein Diagramm im Format `nexus-diagram` (siehe unten), als Mermaid
  oder in der Text-Schreibweise zu liefern. In Drawing Studio: Formen-Menü › „Diagramm aus Text / Mermaid“
  (oder `Strg+K` › „Diagramm“) › Registerkarte wählen › einfügen. Die Formen werden automatisch angeordnet und sind
  danach normale, bearbeitbare Elemente. Eine `.json`-Datei kann auch über Übersicht › „Importieren“ geöffnet werden.

## 2. Formate

| Format | Zweck |
|---|---|
| `nexus-diagram` JSON (`*.nexus-diagram.json`) | strukturiert, für KI gedacht: Elemente, Positionen, Größen, Verbindungen, Beschriftungen, Gruppen, Ebenen, Seiten |
| Markdown „für Claude“ | Gliederung als Text plus das JSON |
| `.nexusdraw` | natives Format, verlustfrei (inkl. Freihand-Punkten, Bildern) |
| SVG / PNG / PDF | Bilder zum Ansehen |

### `nexus-diagram`, Version 1

```json
{
  "format": "nexus-diagram",
  "version": 1,
  "document": { "title": "Login-Ablauf", "project": null },
  "layout": "down",
  "elements": [
    { "id": "start", "type": "ellipse",   "label": "Start" },
    { "id": "login", "type": "rectangle", "label": "Login" },
    { "id": "ok",    "type": "diamond",   "label": "Eingeloggt?" },
    { "id": "dash",  "type": "rounded-rectangle", "label": "Dashboard", "style": { "fill": "#d3f9d8" } }
  ],
  "connections": [
    { "from": "start", "to": "login" },
    { "from": "login", "to": "ok" },
    { "from": "ok", "to": "dash", "label": "ja", "routing": "orthogonal" },
    { "from": "ok", "to": "login", "label": "nein", "routing": "curved" }
  ]
}
```

**Elemente** (`elements[]`): `id` (Pflicht, eindeutig), `type`, optional `label`, `x`, `y`, `width`, `height`, `angle`,
`style`, `layer`, `groups` (Gruppen-IDs), `page` (ID eines `frame`), `locked`, `hidden`, `link`.
Typen: `rectangle`, `rounded-rectangle`, `ellipse`, `circle`, `diamond`, `triangle`, `sticky-note`, `text`, `frame`
(Seite/Zeichenfläche). Beim Lesen kommen außerdem `image`, `freehand`, `line`, `polygon`, `embed` vor
(Freihand-Punkte und Bilddaten nur im nativen Format).

**Verbindungen** (`connections[]`): `from`, `to` (Element-IDs oder `null`), `label`, `routing`
(`straight` | `curved` | `orthogonal`), `startArrow`/`endArrow` (`arrow`, `bar`, `dot`, `circle`, `triangle`, `diamond`
oder `null`; Standard: Pfeil am Ende), `style`, `start`/`end` (absolute Punkte, falls nicht verbunden).

**Stil** (`style`): `stroke`, `fill` (Farben als `#rrggbb`), `strokeWidth`, `strokeStyle` (`solid`|`dashed`|`dotted`),
`opacity` (0–100), `fontSize`, `fontFamily`, `textAlign`, `roughness` (0 klar … 2 skizzenhaft).

**Weitere Felder:** `layers[]` (`id`, `name`, `visible`, `locked`), `pages[]`, `groups[]`, `summary` (nur Lesehilfe:
Zählwerte + Gliederung, wird beim Import ignoriert), `layout` (`down` | `right` | `tree` | `mindmap`) – fehlen
`x`/`y`, ordnet Drawing Studio automatisch und überlappungsfrei an.

Prüfung beim Import: fehlende oder doppelte IDs, unbekannte Typen, ungültige Zahlen, Verbindungen zu fehlenden
Elementen, unbekanntes `routing`/`layout` und mehr als 5000 Elemente werden mit verständlicher Meldung abgelehnt.

### Text-Schreibweise

```
layout: down
(START) -> [LOGIN] -> DASHBOARD
{Eingeloggt?} -> DASHBOARD : ja
DASHBOARD -> EINSTELLUNGEN
A <-> B     Doppelpfeil      A -- B   Linie      A ..> B  gestrichelt      A ~> B  gebogen
```

Formen: `[Rechteck]`, `(Abgerundet/Ellipse)`, `((Kreis))`, `{Raute}`, `<Dreieck>`, `!Notiz!`. Eingerückte Listen
(`- Punkt`) ergeben Baum oder Mindmap (`layout: tree` / `layout: mindmap`).

## 3. MCP-Server

`drawing-studio/mcp/` – lokaler stdio-Server (kein offener Netzwerk-Port). Node 22.18 oder neuer.

### Quellen

- **Nexus (Cloud):** `NEXUS_DRAW_TOKEN=nxd_…` – Zugangsschlüssel aus Drawing Studio › Einstellungen › Zugangsschlüssel.
  Nur-Lesen-Schlüssel empfohlen; zum Erstellen einen Schlüssel mit „schreiben“.
- **Ordner (lokal):** `NEXUS_DRAW_DIR=C:\Users\…\Documents\Nexus Drawing Studio` – z. B. die Sicherungen der Desktop-App.
  Zugriff nur innerhalb dieses Ordners.

Beide können gleichzeitig gesetzt sein; Werkzeuge haben dann ein optionales Argument `source` („Nexus“ oder „Ordner …“).

### Werkzeuge

| Werkzeug | Wirkung |
|---|---|
| `list_drawings` | Zeichnungen auflisten (Suche, Limit) |
| `read_drawing` | Zeichnung als `nexus-diagram` (`structured`), als Gliederung (`outline`) oder Original (`raw`) |
| `analyze_drawing` | Formen/Verbindungen zählen, Startknoten, Zyklen, unverbundene/unbeschriftete Formen, offene Pfeile, Überlappungen |
| `export_drawing` | SVG, JSON oder Markdown |
| `create_drawing` | **nur wenn freigeschaltet:** neue Zeichnung aus `nexus-diagram` |
| Ressource `nexus-drawing://format` | Kurzbeschreibung des Formats |

### Schreibzugriff kontrollieren

- Standard ist **nur lesen**. `create_drawing` erscheint erst mit `NEXUS_DRAW_ALLOW_WRITE=1`, und bei Nexus zusätzlich
  nur, wenn der Schlüssel das Recht „schreiben“ hat.
- Der Server legt nur **neue** Zeichnungen an. Ändern, Überschreiben und Löschen gibt es nicht (weder im MCP-Server noch in
  der Datenbank-Schnittstelle). Im Ordner wird mit „nur neu anlegen“ geschrieben – vorhandene Dateien bleiben unberührt.
- Schlüssel sind widerrufbar, laufen ab (Standard 90 Tage) und sind auf 120 Schreibvorgänge pro Stunde begrenzt.

### Einrichten in Claude Desktop

`%APPDATA%\Claude\claude_desktop_config.json` (Mac: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "nexus-drawing": {
      "command": "node",
      "args": ["C:\\Pfad\\zu\\jopml-nexus\\drawing-studio\\mcp\\src\\server.ts"],
      "env": {
        "NEXUS_DRAW_TOKEN": "nxd_…",
        "NEXUS_DRAW_DIR": "C:\\Users\\NAME\\Documents\\Nexus Drawing Studio"
      }
    }
  }
}
```

Vorher einmal `npm ci` in `drawing-studio/mcp` ausführen. Claude Code: `claude mcp add nexus-drawing -e NEXUS_DRAW_TOKEN=nxd_… -- node /pfad/drawing-studio/mcp/src/server.ts`.

### Getestet

`npm test` in `mcp/` (Ordner-Quelle, Pfadschutz, Schreibsperre, Schlüssel-Quelle ohne Netz) und ein Probelauf über stdio
(`initialize`, `tools/list`). Die Nexus-Quelle ist noch nicht mit einem echten Schlüssel gegen die Live-Datenbank getestet (Schlüssel erzeugt man angemeldet in der Web-App).


## Ideen-Vault für KIs

- `read_vault` (immer verfügbar): Gliederung des Ideen-Vaults oder JSON (`format: "json"`) mit Knoten, Notizen, Status, Schlagwörtern und Verknüpfungen.
- `add_ideas` (mit `NEXUS_DRAW_ALLOW_WRITE=1` und Schreibrecht): legt eine neue Zeichnung „Ideen-Eingang JJJJ-MM-TT hh:mm“ an. Jede Idee ist ein Textelement (eine Idee pro Zeile, `Ast > Idee` ordnet gezielt ein), optional `customData.ideaNote`, `ideaTags`, `ideaSource`. Drawing Studio übernimmt den Eingang beim nächsten Öffnen des Vaults, ordnet ein und legt die Eingangs-Zeichnung in den Papierkorb. Der Vault selbst wird von außen nie überschrieben.
- Vault-Format: Zeichnung mit Titel „Ideen-Vault“; Knoten = Elemente mit `customData.mindmap = "vault"`, `mindNode`, `mindParent` (null = Mitte), `mindLabel`, `mindNote`, `mindTags`, `mindStatus` (neu | geprüft | in Arbeit | erledigt), `mindCreated`, `mindSource`, `mindPinned`, `mindUpdated`, `mindHistory` (bis 5 frühere Fassungen `{at, note}`). Notizen sind Markdown; `[[Titel]]` verknüpft Notizen.
- Ohne MCP: Link `https://…/draw/#/vault?add=<Text>&note=<Notiz>&from=<KI>` trägt eine Idee direkt ein, wenn die Person ihn öffnet.
- Derselbe Eingangs-Weg gilt für den Remote-MCP (persönlicher KI-Link) für ChatGPT, Claude und Gemini.
