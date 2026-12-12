# Drawing Studio – Datenbank und Schnittstellen

Migration: `supabase/migrations/nx_drawing_studio.sql` (mehrfach ausführbar). Getestet mit
`drawing-studio/tests/db/run.sh` gegen Postgres 16 mit Supabase-Stub (Rollen `anon`/`authenticated`, `auth.uid()`),
in CI im Job „database“.

> **Status:** Am 13.12.2026 im Supabase-Projekt eingespielt. Live geprüft: RLS auf allen fünf Tabellen aktiv,
> `anon` ohne Tabellenrechte, keine TRUNCATE-Rechte, interne Speicherfunktion gesperrt; Anlegen, Konfliktprüfung und
> Fremdzugriff mit zwei Testkonten in einer zurückgerollten Transaktion geprüft. Für Änderungen die Datei erneut ausführen
> (mehrfach ausführbar). Fehlt sie, meldet die App „Drawing Studio ist in der Datenbank noch nicht eingerichtet“.
>
> Hinweis: In Nexus sind anonyme Gast-Anmeldungen aktiv. Gäste gelten als `authenticated` und können eigene
> Zeichnungen speichern; fremde sehen sie wie alle anderen nur nach ausdrücklicher Freigabe.

## Tabellen

| Tabelle | Inhalt |
|---|---|
| `nx_drawings` | Zeichnung: `owner_id`, `title`, `project_id`/`project_name`, `favorite`, `tags`, `content` (JSON, ≤ 12 MB), `thumb` (Daten-URL), `element_count`, `rev`, `share_token`, `deleted_at` (Papierkorb), Zeitstempel |
| `nx_drawing_shares` | Freigaben: `drawing_id`, `user_id`, `role` (`view`/`edit`) |
| `nx_drawing_versions` | Versionen: Inhalt, Revision, Grund (`auto`, `manual`, `conflict`, `restore`, `api`); höchstens 60 je Zeichnung, manuelle werden zuletzt gelöscht |
| `nx_draw_library` | eigene Bibliothek (eine Zeile je Person) |
| `nx_draw_tokens` | Zugangsschlüssel: nur SHA-256-Hash, Präfix, Rechte (`read`/`write`), Ablauf (1–365 Tage), Widerruf |

## Row Level Security

Grundsatz: **Jede Zeichnung sieht nur ihre Eigentümerin – außer sie teilt sie ausdrücklich.**

- `nx_drawings`: lesen nur Eigentümerin oder Personen mit Freigabe; anlegen nur mit `owner_id = auth.uid()`;
  direkt ändern und löschen nur die Eigentümerin. Inhalte speichern Bearbeitende über `nx_draw_save`.
- Trigger `nx_drawings_guard`: `owner_id`, `created_at`, `share_token` sind über normale Updates nicht änderbar;
  `rev` und `updated_at` setzt immer der Server.
- `nx_drawing_shares`: sehen/entfernen nur Eigentümerin und die freigegebene Person; anlegen nur über `nx_draw_share`.
- `nx_drawing_versions`: lesen nur, wer die Zeichnung lesen darf; schreiben nur über Funktionen.
- `nx_draw_tokens`: nur eigene; die Spalte `token_hash` ist für `authenticated` gar nicht lesbar.
- `anon` hat keinerlei Tabellenrechte. Öffentlich ist nur `nx_draw_public(token)` für ausdrücklich erstellte Lese-Links.
- Alle Funktionen: `security definer`, `search_path = ''`, Rechte gezielt vergeben (`revoke … from public`).

Die RLS-Tests (`tests/db/rls.test.sql`) prüfen u. a.: fremde Zeichnungen unsichtbar, Lesefreigabe kann nicht schreiben,
Bearbeitungsfreigabe kann speichern aber nicht löschen/teilen, `owner_id` nicht übernehmbar, Konflikt bei veralteter
Revision, Link nur nach Freigabe, Schlüssel nur lesend/schreibend wie vergeben, abgelaufene/widerrufene Schlüssel
abgelehnt, Bibliothek privat.

## Funktionen (RPC) für die angemeldete App

| Funktion | Zweck |
|---|---|
| `nx_draw_save(p_id, p_base_rev, p_title, p_content, p_thumb, p_project_id, p_project_name, p_element_count, p_snapshot, p_force)` | Speichern mit Revisionsprüfung. Antwort `{ok, rev, updated_at}` oder `{conflict, rev, title, content, updated_at}`. `p_force` legt vorher eine Sicherheitsversion an. |
| `nx_draw_restore(p_version)` | Version wiederherstellen (als neue Revision) |
| `nx_draw_share(p_id, p_email, p_role)` | Mit bestätigtem Konto teilen (nur Eigentümerin) |
| `nx_draw_shares(p_id)` | Freigaben einer Zeichnung mit E-Mail (nur Eigentümerin) |
| `nx_draw_set_link(p_id, p_on)` | Lese-Link an/aus, liefert 32-stelliges Token |
| `nx_draw_public(p_token)` | Inhalt über Lese-Link (auch ohne Anmeldung) |
| `nx_draw_token_create(p_name, p_scopes, p_days)` | Zugangsschlüssel erzeugen; Klartext wird **einmal** zurückgegeben (max. 20 aktive) |
| `nx_draw_token_revoke(p_id)` | Schlüssel widerrufen |

## Schlüssel-Schnittstelle `nx_draw_api` (Desktop-App, MCP-Server)

`POST https://qeomooxbfpwvcprvmows.supabase.co/rest/v1/rpc/nx_draw_api` mit `apikey`-Header (öffentlicher anon-Schlüssel)
und Körper `{"p_token":"nxd_…","p_action":"…","p_args":{…}}`.

| Aktion | Recht | Argumente | Ergebnis |
|---|---|---|---|
| `whoami` | read | – | Name, Rechte, Ablauf |
| `list` | read | `query`, `limit` (1–200), `since` | Liste (ohne Inhalt) |
| `get` | read | `id` | Zeichnung mit `content` |
| `versions` | read | `id` | letzte 60 Versionen (ohne Inhalt) |
| `save` | write | `id`, `base_rev`, `title`, `content`, … | wie `nx_draw_save`, Konflikt statt Überschreiben |
| `create` | write | `id` (optional), `title`, `content`, … | neue Zeichnung; vorhandene ID wird abgelehnt |

Sicherheit: falsches Format, unbekannte, abgelaufene und widerrufene Schlüssel ergeben dieselbe Meldung
„Ungültiger Schlüssel.“; es gibt **keine Löschaktion**; höchstens 120 Schreibvorgänge pro Stunde; `last_used_at` wird
mitgeschrieben. Ein Schlüssel sieht genau das, was seine Eigentümerin sieht.

## Dateiformate

- **`.nexusdraw`** (nativ, verlustfrei): `{"type":"nexus-drawing","version":1,"title",…,"content":{elements, appState, files, meta:{layers}}}`.
  Beim Import werden unbekannte Felder verworfen und Größen geprüft (≤ 12 MB).
- **`.excalidraw`**: Standardformat von Excalidraw (Import und Export).
- **`nexus-diagram` JSON**: strukturiertes, KI-lesbares Format, siehe [Claude-Integration](DRAWING_STUDIO_CLAUDE_INTEGRATION.md).
