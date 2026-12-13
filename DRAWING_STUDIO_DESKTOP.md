# Drawing Studio – Windows-Desktop-App

Tauri v2 (Rust + System-WebView2). Die App enthält das komplette Frontend (`dist-desktop`) und braucht
**keinen Entwicklungsserver und kein Internet** zum Arbeiten.

## Was die Desktop-App kann

- Alles aus der Web-App, offline. Zeichnungen liegen in der App (IndexedDB der WebView).
- **Lokale Dokumente:** jede Zeichnung wird zusätzlich als `.nexusdraw` unter
  `Dokumente\Nexus Drawing Studio\` gespeichert (3 s nach einer Änderung). Diese Dateien kann auch der MCP-Server lesen.
- **Dateizuordnung:** Doppelklick auf eine `.nexusdraw`-Datei öffnet sie in der App (auch wenn die App schon läuft:
  nur eine Instanz). Gelesen werden nur `.nexusdraw`, `.excalidraw`, `.json` bis 12 MB.
- **Speichern unter / Export** über native Windows-Dialoge.
- **Sync:** Web-Anmeldung funktioniert in der Desktop-App nicht (andere Herkunft). Stattdessen in der Web-App
  Einstellungen › Zugangsschlüssel › „Schlüssel erstellen“ (Rechte lesen + schreiben), in der Desktop-App
  Einstellungen › „Mit Nexus verbinden (Zugangsschlüssel)“ einfügen › „Verbinden“. Danach gleicht die App wie im Web ab.
- **Updates:** Einstellungen › „Nach Updates suchen“ fragt die GitHub-Releases (`drawing-studio-vX.Y.Z`) ab und öffnet
  bei neuer Version die Download-Seite.

Sicherheit: Content-Security-Policy ohne fremde Skripte; Tauri-Rechte minimal (Dialoge, Schreiben nur im Ordner
`Dokumente\Nexus Drawing Studio`, externe Links nur `https://`).

## Setup bauen

### Über GitHub Actions (empfohlen)

Workflow **„Drawing Studio Desktop (Windows)“** (`.github/workflows/drawing-studio-desktop.yml`):

- manuell: GitHub › Actions › Workflow wählen › „Run workflow“. Ergebnis: Artefakt `nexus-drawing-studio-windows`
  mit `Nexus Drawing Studio_1.0.0_x64-setup.exe`.
- Release: Tag `drawing-studio-vX.Y.Z` setzen – entweder `git tag drawing-studio-v1.0.0 && git push origin drawing-studio-v1.0.0`
  oder auf GitHub › Releases › „Draft a new release“ › neuen Tag `drawing-studio-v1.0.0` auf `main` › „Publish release“.
  Der Workflow baut das Setup und hängt es an das Release – darauf zeigt auch die Update-Prüfung.

Vor einem neuen Release die Version an drei Stellen erhöhen: `drawing-studio/package.json`,
`drawing-studio/desktop/src-tauri/tauri.conf.json`, `drawing-studio/src/config.ts` (`version`).

### Lokal auf Windows (z. B. JARON-DESKTOP2)

Voraussetzungen: Node 22, Rust (rustup, stable, MSVC), Visual Studio Build Tools „Desktopentwicklung mit C++“.
WebView2 ist auf Windows 10/11 vorhanden; das Setup lädt es sonst nach.

```powershell
cd drawing-studio
npm ci
npx tauri build
# Ergebnis: desktop\src-tauri\target\release\bundle\nsis\Nexus Drawing Studio_1.0.0_x64-setup.exe
```

Das Setup installiert pro Benutzer (keine Administratorrechte), auf Deutsch oder Englisch, mit Startmenü-Eintrag,
Deinstallation und Dateizuordnung.

## Getestet

- `cargo test` (Dateiauswahl aus Startargumenten) – bestanden.
- Linux-Build (`npx tauri build --debug --no-bundle`) gebaut und gestartet; eine `.nexusdraw`-Datei als Argument wurde geöffnet und angezeigt.
- **Nicht lokal getestet:** der Windows-NSIS-Build selbst – er läuft erst im Windows-Workflow (siehe Pull Request).

## Extern noch nötig

1. **Code-Signatur (optional, empfohlen):** Ohne Zertifikat zeigt Windows SmartScreen beim ersten Start
   „Der Computer wurde durch Windows geschützt“ → „Weitere Informationen“ → „Trotzdem ausführen“.
   Für eine Signatur: Code-Signing-Zertifikat (OV/EV oder Azure Trusted Signing) beschaffen, als GitHub-Secrets
   hinterlegen und in `tauri.conf.json` unter `bundle.windows` (`certificateThumbprint` bzw. `signCommand`) eintragen.
2. **Stilles Auto-Update (optional):** braucht das Tauri-Updater-Plugin und ein Schlüsselpaar
   (`npx tauri signer generate`). Den privaten Schlüssel als Secret `TAURI_SIGNING_PRIVATE_KEY` hinterlegen, den
   öffentlichen in `tauri.conf.json` (`plugins.updater.pubkey`), und im Workflow `latest.json` mit veröffentlichen.
   Bis dahin gibt es den Update-Hinweis mit Download-Link (umgesetzt).
3. **Aktions-Versionen:** `actions/checkout` und `actions/setup-node` sind auf Commit-SHAs festgelegt;
   `actions/upload-artifact@v4` und `actions/download-artifact@v4` auf Versions-Tags, weil die SHAs aus dieser
   Umgebung nicht abrufbar waren. Bei Bedarf ebenfalls auf SHAs festlegen.
