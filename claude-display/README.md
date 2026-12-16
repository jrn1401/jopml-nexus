# Claude-Status-Display

Ein kleines Display, das irgendwo steht und zeigt, was Claude Code gerade macht:

- **Status**: arbeitet / wartet auf dich / fertig / bereit, Projekt, Aufgabe, laufendes Werkzeug
- **Kontingent**: Ring „genutzt“ für das 5-Stunden-Fenster, darunter 5 h und 7 Tage mit genutzt/frei und wann es zurückgesetzt wird, Kontext und Kosten
- **Hinweise**: „Claude braucht deine Freigabe“, „Projekt X fertig nach 12 min“
- **Laufende Prozesse**: alle offenen Claude-Code-Sitzungen mit Zustand und Fortschritt
- **Fortschritt in Prozent**: aus der Aufgabenliste von Claude (erledigte / alle Schritte)
- **Ausgewähltes Projekt**: „Alle Projekte“ oder ein einzelnes Projekt. Mit ← / → wechseln; Status, Hinweise, Prozesse und Fortschritt zeigen dann nur dieses Projekt. Das Kontingent gilt immer für das ganze Konto.
- **an/aus**: Bildschirm aus (ESP32: Hintergrundlicht aus), ein Tipp schaltet wieder ein
- **Homelab-Seite**: hinter dem letzten Projekt (→). Zeigt alle Rechner aus dem Homelab-Kit (Rolle, online/offline, RAM, freie Platte, Container) und Warnungen wie „Platte fast voll“ oder „offline“. Das Kontingent bleibt sichtbar. Details unten.

Bedienung im Browser: Knöpfe rechts, oder Pfeiltasten und Leertaste. Auf dem ESP32: Touch-Knöpfe am rechten Rand, optional echte Taster.

```
Claude Code (PC)                       Nexus (Supabase)                  Display
statusLine + Hooks ──► nexus-claude-status.mjs ──► nx-apps /heartbeat ──► nx_apps ◄── GET nx-apps/status ◄── ESP32 oder Browser
                                                   nx-apps /logs                       (Display-Schlüssel, nur lesen)
```

## Woher die Daten kommen

| Anzeige | Quelle in Claude Code |
|---|---|
| Kontingent 5 h / 7 Tage, Reset-Zeit | Statuszeile, Feld `rate_limits` (nur Pro/Max/Ultra, erst nach der ersten Antwort einer Sitzung) |
| Kontext %, Modell, Kosten (Schätzung) | Statuszeile, `context_window`, `model`, `cost` |
| Aufgabe | Hook `UserPromptSubmit` (erste Zeile deines Prompts, abschaltbar) |
| Laufendes Werkzeug | Hook `PreToolUse` |
| Fortschritt % | Hook `PostToolUse` auf `TodoWrite` bzw. `TaskCreate`/`TaskUpdate` (Claudes Aufgabenliste) |
| Wartet auf dich | Hook `Notification` |
| Fertig | Hook `Stop` |

Grenzen: Ohne Aufgabenliste gibt es keinen echten Prozentwert, dann läuft der Balken als „arbeitet“. Sitzungen in der Cloud (claude.ai/code) laufen nicht auf deinem PC und tauchen deshalb nicht auf. Das Kontingent ist der Wert, den Claude Code selbst meldet; ohne Pro/Max bleibt die Kachel leer.

## Einrichten

1. **Nexus**: Apps › „App verbinden“ › Name `Claude Code`, Rechte **Heartbeat** und **Logs** (Befehle braucht es nicht). Verbindungsschlüssel `nxk_…` kopieren.
2. **PC mit Claude Code** (Node 18+):
   ```
   node claude-display/nexus-claude-status.mjs install nxk_…
   node claude-display/nexus-claude-status.mjs test
   ```
   `install` trägt Statuszeile und Hooks in `~/.claude/settings.json` ein (Sicherung daneben). Eine eigene Statuszeile bleibt erhalten und wird weiter angezeigt. Rückgängig: `… uninstall`.
   Am besten das Skript an einen festen Ort legen, z. B. `%USERPROFILE%\.claude\nexus-status\`, und von dort installieren.
3. **Display-Schlüssel**: Nexus › Apps › Claude Code › Schlüssel › **Display-Schlüssel erzeugen**. Er kann nur lesen.
4. **Anzeige**
   - Browser, altes Handy oder Tablet: `https://jrn1401.github.io/jopml-nexus/claude-display/#key=nxk_…` öffnen (der Schlüssel wird nur auf dem Gerät gespeichert und aus der Adresse entfernt). Vorschau ohne Schlüssel: `…/claude-display/#demo`.
   - ESP32: siehe unten.

Einstellungen in `~/.claude/nexus-status/config.json`: `sendPrompt` (Anfang des Prompts senden, Standard `true`), `sendTool` (Werkzeug mit Datei/Befehl senden, Standard `true`).

## ESP32 „Cheap Yellow Display“ (ESP32-2432S028R, 2,8", 320 × 240)

Ordner `firmware/cyd` (PlatformIO, z. B. in VS Code):

1. `include/secrets.example.h` nach `include/secrets.h` kopieren, WLAN und Display-Schlüssel eintragen.
2. Per USB anschließen, `pio run -e cyd -t upload`.
   Weißes Bild oder falsche Farben? Dann ist es die Variante mit zwei USB-Buchsen: `-e cyd2usb`.
3. Steht das Bild auf dem Kopf: in `secrets.h` `#define SCREEN_ROTATION 3`.

Echte Taster (optional): in `secrets.h` `#define USE_BUTTONS 1`, Taster gegen GND an GPIO 22 (←), 27 (an/aus) und 35 (→). GPIO 35 braucht einen 10-kΩ-Widerstand nach 3,3 V. Die Pins liegen an den Steckern P3 und CN1 (JST 1,25 mm).

Die RGB-LED auf der Rückseite: blau = arbeitet, gelb blinkend = wartet auf dich, grün = fertig, rot = keine Verbindung.
Das Gerät fragt alle 10 Sekunden ab und zeichnet nur neu, wenn sich etwas geändert hat.

## Sicherheit

- Der PC nutzt einen normalen App-Schlüssel (`nxk_`, nur Heartbeat + Logs). Nexus speichert nur den Hash.
- Das Display nutzt einen eigenen Display-Schlüssel mit dem einzigen Recht `display`: nur `GET /status`, kein Anmelden, kein Senden, keine Befehle. Widerrufen unter App › Schlüssel.
- Die Firmware prüft das TLS-Zertifikat nicht (`setInsecure`), weil der Schlüssel nur lesen kann. Wer das will, setzt ein Root-Zertifikat mit `client.setCACert()`.
- Gesendet werden keine Dateiinhalte und keine Antworten von Claude, nur Projektname, Kennzahlen und (abschaltbar) Prompt-Anfang und Werkzeug.

## Einkaufsliste

| Teil | Suchbegriff | Pflicht? |
|---|---|---|
| Display-Board 2,8" mit Touch | `ESP32-2432S028R` | ja |
| USB-Datenkabel (Micro-USB, bei Zweifach-USB-Variante USB-C) | `Micro USB Datenkabel` | ja, falls nicht dabei |
| USB-Netzteil 5 V | `USB Netzteil 5V 1A` | ja, falls keins da |
| Gehäuse/Ständer | `ESP32-2432S028R Gehäuse` | nein |
| Taster 12 mm (für ← und →) | `Drucktaster 12mm Arduino` | nein |
| Wipp-/Kippschalter oder dritter Taster für an/aus | `Mini Wippschalter` | nein |
| JST-1,25-mm-Kabel 4-polig | `JST 1.25mm 4 Pin Kabel` | nein (oft beim Board dabei) |
| Widerstand 10 kΩ (für GPIO 35) | `Widerstand 10k Sortiment` | nur mit echten Tastern |

## Homelab-Seite

Die Seite erscheint von selbst, sobald die Schnittstelle Homelab-Daten liefert. Rechner kommen über das Homelab-Kit (`jrn1401/homelab-kit`) als Nexus-Apps: ihr Agent meldet sich mit der Plattform `<OS>-<Rolle>` (z. B. `Linux-server`, `Windows-ai-node`, `Linux-pi`) und schickt `ram_used_pct`, `disk_free_pct`, `load_1m`, `containers`.

- Abruf: `GET nx-apps/status?homelab=1` mit demselben Display-Schlüssel. Zusätzlich kommt `homelab: {nodes, online, total}`.
- Es zählen nur Apps **desselben Nexus-Kontos** wie der Display-Schlüssel, höchstens 12, sortiert Server → KI-Knoten → Pi → PC.
- Hostnamen, IP-Adressen und andere Kennzahlen verlässt die Funktion nicht; pro Rechner gibt es nur Name, Rolle, Status, RAM, freie Platte, Last, Container und eine Warnung.
- Offline gilt ein Rechner, wenn er länger als 3 × sein Abfrage-Intervall (mindestens 90 s) still ist. Warnung bei weniger als 10 % freier Platte oder mehr als 92 % RAM.
- Logik: `supabase/functions/nx-apps/homelab.ts`, Test: `node --experimental-strip-types --test supabase/functions/nx-apps/homelab.test.ts`.
- Vorschau: `…/claude-display/#demo`, dann fünfmal → (oder Pfeiltaste rechts).

**Wichtig:** Live erscheint die Seite erst, wenn die geänderte Edge Function `nx-apps` deployt ist. Bis dahin ignoriert die alte Funktion `homelab=1` einfach, und Browser und ESP32 zeigen die Seite nicht an. Nichts geht kaputt.
