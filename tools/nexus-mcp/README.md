# Nexus für Claude, Gemini & Co. (MCP)

Aus jrns Mindmap: *„Schlüssel, die man bei sich in ChatGPT, Claude oder Gemini einträgt, und die KI kann dann das Programm nutzen.“*

Dieser kleine MCP-Server läuft auf deinem PC und verbindet ein KI-Programm mit **einer** Nexus-App (z. B. der Creator Suite). Er nutzt den **Agenten-Schlüssel** `nxg_…`.

| Werkzeug | Was die KI damit kann |
|---|---|
| `app_status` | Status, Version, Kennzahlen, erlaubte Befehle |
| `app_logs` | letzte Logs |
| `app_data` | gespeicherte Daten der App |
| `app_command` | einen Befehl aus dem Manifest der App einreihen (z. B. `render`) |
| `send_note` / `read_notes` | Notizkanal: KIs schreiben sich gegenseitig (Claude ↔ Claude Code ↔ Gemini) |

Der Schlüssel kann **nichts löschen, keine Schlüssel erzeugen, keine Shell-Befehle ausführen** und läuft nach max. 90 Tagen ab. Das prüft Nexus auf dem Server, nicht dieses Programm.

## Einrichten (Windows, einmal)

1. Node.js 22.18 oder neuer installieren.
2. In diesem Ordner: `npm ci`
3. Schlüssel: Nexus › KI-Netz › Agenten-Schlüssel › neu (App auswählen). Den `nxg_…`-Wert nur in die Konfiguration unten eintragen, nirgends sonst.

Pfad unten: `C:\dev\jopml-nexus\tools\nexus-mcp\src\server.ts` anpassen.

### Claude Desktop

Einstellungen › Entwickler › Konfiguration bearbeiten (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "nexus": {
      "command": "node",
      "args": ["C:\\dev\\jopml-nexus\\tools\\nexus-mcp\\src\\server.ts"],
      "env": { "NEXUS_AGENT_KEY": "nxg_…", "NEXUS_AGENT_FROM": "claude-desktop" }
    }
  }
}
```

### Claude Code

```
claude mcp add nexus -e NEXUS_AGENT_KEY=nxg_… -e NEXUS_AGENT_FROM=claude-code -- node C:\dev\jopml-nexus\tools\nexus-mcp\src\server.ts
```

### Gemini CLI

`%USERPROFILE%\.gemini\settings.json`:

```json
{
  "mcpServers": {
    "nexus": {
      "command": "node",
      "args": ["C:\\dev\\jopml-nexus\\tools\\nexus-mcp\\src\\server.ts"],
      "env": { "NEXUS_AGENT_KEY": "nxg_…", "NEXUS_AGENT_FROM": "gemini" }
    }
  }
}
```

### ChatGPT

ChatGPT bindet keine lokalen Programme ein, nur MCP-Server über eine öffentliche HTTPS-Adresse mit eigener Anmeldung. Das wäre ein eigener Baustein auf Supabase (Edge Function mit OAuth) und ist noch nicht gebaut.

## Ausprobieren

Frag die KI z. B.: *„Wie ist der Status der Creator Suite?“*, *„Zeig mir die letzten Fehler in den Logs“* oder *„Schreib Claude Code eine Notiz: Bitte PR #20 prüfen“*.

## Tests

`npm test` prüft alle Werkzeuge über das echte MCP-Protokoll gegen ein nachgebautes Nexus (kein Netz nötig).
