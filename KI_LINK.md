# KI-Link: Claude, ChatGPT und Gemini im eigenen Nexus-Konto

Jeder Nutzer erzeugt unter **#/ki-link** (Einstellungen › KI-Link) einen persönlichen Link. Den fügt er in seine KI ein.
Die KI kann dann im Konto des Nutzers arbeiten: Aufgaben, Events (mit Ablauf, Kosten, Einnahmen, Schichten), Projekte,
Websites lesen, Ideen in den Ideen-Vault legen. Löschen geht über den Link nie.

| Teil | Datei |
|---|---|
| Datenbank (Links, Werkzeuge, Rechte, Rate-Limit) | `supabase/migrations/nx_mcp_links.sql` |
| Remote-MCP-Server (Streamable HTTP, JSON) | `supabase/functions/nx-mcp/index.ts` (Deploy mit `verify_jwt = false`) |
| Seite in Nexus | `views/kilink.js` (Admin: `#/ki-link`, Nutzerbereich: `#/ki-link`) |
| Tests | `supabase/tests/nx_mcp_links.test.sql`, `supabase/functions/nx-mcp/index.test.ts` |

## Adresse
`https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-mcp/nxm_…` (Token im Pfad) oder ohne Token mit `Authorization: Bearer nxm_…`.

## Einbinden
- **ChatGPT** (Plus/Pro/Business): Einstellungen › Apps & Konnektoren › Erweitert › Entwicklermodus › Erstellen › URL einfügen, Authentifizierung „Keine“.
- **Claude**: Einstellungen › Konnektoren › Eigenen Konnektor hinzufügen › URL. Claude Code: `claude mcp add --transport http nexus <URL>`.
- **Gemini CLI**: `~/.gemini/settings.json` → `{"mcpServers":{"nexus":{"httpUrl":"<URL>"}}}`.

## Sicherheit
- Token `nxm_` + 48 Hex, nur als SHA-256-Hash gespeichert, Klartext einmal angezeigt; max. 10 aktive Links pro Konto; Gültigkeit 30/90/365 Tage.
- Tabelle `nx_mcp_links` ohne Rechte für anon/authenticated; einziger anon-Zugang ist `nx_mcp_call` (prüft Hash, Widerruf, Ablauf, Sperre, 120 Aufrufe/min).
- Normale Nutzer: nur eigene `nx_*`-Zeilen (owner_id). Admins (jopml_admins / cc_roles admin): Control-Center-Daten `cc_*`.
- „Nur lesen“-Links sehen keine Schreibwerkzeuge und werden beim Schreiben abgewiesen.
- Ideen landen als Zeichnung „Ideen-Eingang …“; der Ideen-Vault im Drawing Studio übernimmt sie beim Öffnen.
