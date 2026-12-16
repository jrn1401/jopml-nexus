# Nexus App-SDK

Verbindet eigene Apps (Creator Suite, Makro-Launcher, …) mit der **App-Zentrale** in JOPML Nexus (`#/apps`).

| Datei | Für |
|---|---|
| [`nexus-app.js`](nexus-app.js) | JavaScript/TypeScript – Node 18+, Deno, Bun, Browser |
| [`nexus_app.py`](nexus_app.py) | Python 3.8+ |

Beide ohne Abhängigkeiten: Datei ins Projekt kopieren. Den Verbindungsschlüssel (`nxk_…`) bekommst du in Nexus unter **Apps › App verbinden** – zusammen mit einem fertigen Prompt für Claude Code.

## Ablauf

1. `POST /connect` mit dem Verbindungsschlüssel: Die App kalibriert sich (Befehle, Kennzahlen, Daten) und bekommt ein Sitzungs-Token `nxa_…` (24 h).
2. `POST /heartbeat` alle `poll_seconds`: Status, Kennzahlen, Prozesse → Antwort enthält offene Befehle und ggf. ein neues Token.
3. `POST /logs`, `POST /data`, `POST /commands/<id>/result`, `POST /disconnect`.

API: `https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps`

## Sicherheit

- Schlüssel nur als Umgebungsvariable `NEXUS_APP_KEY` oder Datei in `.gitignore` – nie ins Repo.
- Nexus speichert nur SHA-256-Hashes. Rechte pro Schlüssel: `heartbeat`, `logs`, `data`, `commands`. Zusätzlich gibt es Display-Schlüssel (nur Recht `display`) für `GET /status`: liest Status, Kennzahlen, Prozesse und die letzten Hinweise einer App, ohne Anmeldung per Sitzungs-Token.
- Sitzungs-Tokens erneuern sich selbst. Der Verbindungsschlüssel rotiert alle 30 Tage, wenn die App ihn speichern darf (`saveKey` / `key_file`); der alte gilt dann noch 7 Tage.
- Befehle sind nur die, die die App selbst gemeldet hat (plus `ping`). Keine Shell-/Code-Befehle anbieten.
