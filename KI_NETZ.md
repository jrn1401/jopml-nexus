# KI-Netz

KI-Anfragen der Creator Suite laufen über **Supabase als Empfang und Vermittlung**. Deine **PCs** und ein
**Oracle-Server (Always Free)** holen sich die Arbeit nur ausgehend ab und rechnen mit Ollama. Oracle speichert
alle Ergebnisse **verschlüsselt**; danach wird der Inhalt in Supabase gelöscht. Kein Rechner braucht einen offenen
Port, deshalb ist für KI-Anfragen kein Tailscale nötig.

```
Creator Suite · KI (ki.html, Handy/PC)  ──Google-Login──►  Supabase (nx_ai_*: Schlüssel, Warteschlange)
        ▲                                                     │  ▲
        └────────── Ergebnis live (Realtime) ◄────────────────┘  │ holen ab / liefern (Token nxw_, nur ausgehend)
                         ┌───────────────────────────────────────┼────────────────────┐
                   Oracle-Server                              dein PC               weitere PCs
            Tresor (AES-256-GCM) + kleine Modelle        große Modelle (Ollama)
```

## Teile

| Datei | Zweck |
| --- | --- |
| `supabase/migrations/nx_ai_net.sql` | Tabellen, RPCs, RLS, Pflege-Job (mehrfach ausführbar) |
| `ki.html`, `ki.js` | Creator Suite · KI: Google-Login, Schlüssel einlösen, Chat, Verlauf, Tresor laden |
| `views/creator.js` | Nexus › KI-Netz · Creator Suite (`#/kinetz`): Übersicht mit Engine-Status, Reiter Creator Suite (Studio eingebettet) und Anmeldung |
| `views/kinetz.js` | Bausteine der Übersicht: Zugangsschlüssel, Mitglieder, Rechenknoten, Warteschlange, Agenten-Schlüssel |
| `studio/` | Gebaute Creator Suite (Quelle: creator-suite `apps/studio`, `build:nexus`); übernimmt die Nexus-Anmeldung, „Zurück zu Nexus · KI-Netz“ |
| `agent/ki_worker.py` | Worker für PC und Oracle (nur Standardbibliothek; Tresor braucht `cryptography`) |
| `tools/ki-netz/setup-linux.sh` | Oracle- bzw. Linux-PC einrichten (Dienst mit Härtung) |
| `tools/ki-netz/install-windows.ps1` | Windows-PC: Token ablegen, Worker bei Anmeldung starten |
| `tools/ki-netz/nexus_agent.py` | Agenten-Schlüssel für Claude Code: App lesen, Manifest-Befehle schicken |
| `tools/nexus-mcp/` | derselbe Schlüssel als MCP-Server für Claude Desktop, Claude Code und Gemini CLI |
| `supabase/tests/`, `agent/test_ki_worker.py` | SQL-Tests gegen lokales PostgreSQL, Worker-Tests |

## Einrichten (Reihenfolge)

1. **Migration** `supabase/migrations/nx_ai_net.sql` im SQL Editor einspielen (Projekt „jopml“).
2. **Oracle-Server:** VM *Ampere A1* (Ubuntu 24.04, 2 OCPU/12 GB) anlegen, optional ein Block-Volume (z. B. 150 GB)
   unter `/srv/tresor` mounten. In Nexus › KI-Netz › *Rechner hinzufügen* → Art *Oracle* → Token kopieren. Auf der VM:
   `git clone https://github.com/jrn1401/jopml-nexus && cd jopml-nexus && sudo bash tools/ki-netz/setup-linux.sh oracle`.
   Den angezeigten **Tresor-Schlüssel** sicher aufbewahren (z. B. Vaultwarden) – ohne ihn sind die Daten verloren.
   In der Oracle-Konsole bleibt in der Security List nur SSH (22) offen; der Worker braucht keinen eingehenden Port.
3. **Dein PC:** *Rechner hinzufügen* → Art *PC* → `powershell -ExecutionPolicy Bypass -File tools\ki-netz\install-windows.ps1`.
4. **Zugang verschicken:** *Schlüssel erzeugen* → Link per WhatsApp/Mail. Die Person öffnet ihn, meldet sich mit Google
   an, fertig. Der Schlüssel gilt einmal und gehört danach zu diesem Konto.

## Ablauf und Regeln

- Aufgabenarten: `chat`, `generate`, `embed` (Mitglieder) und `restore` (Tresor). Eingabe max. 64 KB, Ergebnis max. 256 KB.
- Verteilung: höchste Priorität zuerst, dann älteste; nur an Knoten, die das Modell gemeldet haben und die Art dürfen;
  `max_parallel` pro Knoten exakt (Zeilensperre + `SKIP LOCKED`).
- Lease 300 s, verlängert durch Fortschritt; abgelaufen → zurück in die Warteschlange, nach 3 Versuchen *Fehler*.
  Ohne passenden Knoten verfällt eine Aufgabe nach 24 h.
- Oracle holt fertige Ergebnisse alle 30 s ab, verschlüsselt sie (AES-256-GCM, AAD = Aufgabe + Eigentümer) und
  bestätigt; Supabase löscht dann Eingabe und Ergebnis. Spätestens nach 7 Tagen löscht Supabase Inhalte ohnehin.
- Verlauf aus dem Tresor: `nx_ai_restore` legt eine `restore`-Aufgabe an; nur ein Tresor-Knoten holt sie, und er
  gibt nur Einträge des Eigentümers heraus.

## Agenten-Nachrichten (Claude ↔ Claude Code)

Claude im Chat und Claude Code auf dem PC nutzen denselben Agenten-Schlüssel `nxg_` der App „Creator Suite“.
Damit lesen beide Status, Logs und Daten der App, schicken nur Manifest-Befehle – und schreiben sich Notizen:

```bash
export NEXUS_AGENT_KEY=nxg_…            # nie ins Repo, nur Umgebung oder Passwortmanager
python3 tools/ki-netz/nexus_agent.py note "Engine-Anbindung getestet" --to claude-chat --ref "PR #13"
python3 tools/ki-netz/nexus_agent.py notes --for claude-code
python3 tools/ki-netz/nexus_agent.py watch --for claude-code
```

Notizen sind Logs der App mit Quelle `agent:<absender>` (in Nexus › Apps sichtbar), max. 2000 Zeichen, 30 pro Minute.
Migration: `supabase/migrations/nx_ai_agent_notes.sql` (nach `nx_ai_net.sql`). Code-Änderungen laufen weiter über GitHub-PRs.

## Übergabe zwischen KIs (Arbeitsprotokoll)

Ist Claude, Gemini oder ChatGPT am Limit, hält die KI den Stand fest; jede andere KI macht genau dort weiter.

```bash
export NEXUS_AGENT_KEY=nxg_…   NEXUS_AGENT_FROM=claude-code
python3 tools/ki-netz/nexus_agent.py handoff put --project "Creator Suite" --task "…" --done "…" --next "…" \
        --files "a.ts,b.ts" --repo jrn1401/creator-suite --branch claude/x --reason "Claude-Limit"
python3 tools/ki-netz/nexus_agent.py handoff list            # offene Übergaben
python3 tools/ki-netz/nexus_agent.py handoff take <id>       # übernehmen, gibt den Weiter-Prompt aus
python3 tools/ki-netz/nexus_agent.py handoff done <id> "Ergebnis"
```

In Nexus (KI-Netz · Creator Suite › Übersicht) zeigt die Karte „Übergaben“ alle offenen Einträge: Weiter-Prompt kopieren
(für eine andere KI), „Im KI-Netz weitermachen“ (die Creator-Suite-KI auf den eigenen PCs schreibt Plan und Code-Vorschlag,
„Ins Protokoll übernehmen“ hängt ihn an), Fortschreiben, Erledigt. Jede Person sieht nur ihre eigenen Übergaben.
RPCs: `nx_ai_handoff_save` (angemeldet), `nx_ai_agent_handoff_save` / `nx_ai_agent_handoffs` (Agenten-Schlüssel, Recht „read“).
Höchstens 20 Einträge pro Minute; erledigte Übergaben werden nach 90 Tagen gelöscht (Cron `nx_ai_handoff_daily`).

### Automatisch aus Claude Code (`tools/ki-netz/claude-handoff.mjs`)

Einmal auf dem PC einrichten, danach entstehen die Übergaben von selbst:

```bash
node tools/ki-netz/claude-handoff.mjs install --statusline   # Hooks Stop/PreCompact/SessionEnd + Statuszeile
# Schlüssel: Umgebungsvariable NEXUS_AGENT_KEY=nxg_… oder ~/.claude/nexus-handoff/config.json {"key":"nxg_…"}
node tools/ki-netz/claude-handoff.mjs now "Grund"              # sofort eine Übergabe schreiben
node tools/ki-netz/claude-handoff.mjs uninstall
```

- Pro Repository und Branch genau **eine** Übergabe, die fortgeschrieben wird (Aufgabe = letzter Prompt, nächster Schritt = Ende der letzten Antwort, Dateien = geänderte Dateien ohne `.env`/Schlüsseldateien, letzte 5 Commits, Repo/Branch).
- **Limit erkannt** (Statuszeile ≥ 90 % im 5-Stunden- oder Wochenfenster, oder Limit-Meldung im Verlauf) → sofort mit Grund „Claude-Limit (x %)“. Sonst höchstens alle 2 Minuten.
- Ohne Text: `{"sendText": false}` in der config.json – dann gehen weder Prompt noch Antwort nach Nexus.
- Der Hook blockiert Claude Code nie (Fehler nur auf stderr). Eine vorhandene eigene Statuszeile wird nicht überschrieben; dann liest das Skript die Werte aus `nexus-claude-status.mjs`.
- Weiterarbeiten mit anderer KI: Creator Suite › „Weiterprogrammieren“ öffnet die Übergabe mit Repo, Diff und Dateien.

## Sicherheit

| Thema | Umsetzung |
| --- | --- |
| Anmeldung | Google über Supabase-Auth; anonyme Konten ausgeschlossen |
| Zugangsschlüssel `nxz_` | 192 Bit Zufall, nur SHA-256 gespeichert, atomar einmal einlösbar, an `auth.uid()` gebunden, verfällt (Standard 14 Tage), 5 Fehlversuche/Stunde |
| Link | Schlüssel steht hinter `#` (nie an Server/Logs), wird nach dem Laden aus der Adresszeile entfernt |
| Daten | RLS: Mitglieder lesen nur eigene Aufgaben; Schreiben nur über RPCs; Tabellen für anon/authenticated gesperrt |
| Rechenknoten `nxw_` | Token-Hash, erlaubte Arten, widerrufbar (laufende Aufgaben gehen zurück); feste Handler, keine Shell; Ollama nur 127.0.0.1 |
| Agenten-Schlüssel `nxg_` | an eine App gebunden; Rechte *Lesen*/*Befehle*; nur `ping` + Manifest-Befehle; 20 Befehle/min; max. 90 Tage; widerrufbar |
| Oracle | Dienst als eigener Benutzer, `ProtectSystem=strict`, nur Tresor beschreibbar; Schlüssel 0600; keine offenen Ports |

## Free-Tier (Stand 13.12.2026)

Supabase Free: 500 MB Datenbank, 5 GB Datenverkehr, 500.000 Edge-Function-Aufrufe (nicht genutzt: Worker sprechen
direkt RPCs an), Pause nach 7 Tagen Inaktivität (die Worker halten das Projekt aktiv). Oracle Always Free: Ampere A1
mit 2 OCPU/12 GB (seit 15.06.2026), 200 GB Block-Speicher, 10 TB Datenverkehr. Eine Always-Free-VM kann gestoppt
werden, wenn sie 7 Tage kaum ausgelastet ist; gestoppt heißt nicht gelöscht – Nexus zeigt sie dann als offline.

## Tests

```bash
python3 -m unittest agent/test_ki_worker.py
sudo -u postgres bash supabase/tests/run.sh      # braucht ein lokales PostgreSQL 16+
```
