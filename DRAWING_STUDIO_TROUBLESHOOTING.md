# Drawing Studio – Fehlerbehebung

| Problem | Ursache und Lösung |
|---|---|
| Hinweis „Drawing Studio ist in der Datenbank noch nicht eingerichtet (Migration nx_drawing_studio.sql fehlt).“ | Migration einspielen: Supabase › SQL Editor › Inhalt von `supabase/migrations/nx_drawing_studio.sql` ausführen. Bis dahin funktioniert alles lokal. |
| Status „Nur auf diesem Gerät“, obwohl in Nexus angemeldet | Drawing Studio muss unter derselben Adresse wie Nexus laufen (`…github.io/jopml-nexus/draw/`). In Nexus neu anmelden, dann Drawing Studio neu laden. In der Desktop-App: Zugangsschlüssel verbinden. |
| Status „Offline“ oder „Sync-Fehler“ | Kein Netz oder Server nicht erreichbar; die Ursache steht im Tooltip des Status. Änderungen bleiben lokal und werden automatisch nachgeholt (wieder online, alle 45 s, beim Zurückkehren zum Tab). |
| Status „Anmeldung abgelaufen“ | In Nexus neu anmelden bzw. in der Desktop-App den Zugangsschlüssel neu verbinden. |
| Status „Nur lokal“ | Migration fehlt (siehe erste Zeile). |
| Zwei Geräte haben gleichzeitig geändert | Wird automatisch Element für Element zusammengeführt; der überschriebene Stand liegt als Version „Konflikt“ unter Versionen. |
| Zeichnung versehentlich gelöscht | Übersicht › Papierkorb › „Wiederherstellen“. Einzelne Schritte: Versionen (Datei-Menü). |
| Browser hat lokale Daten gelöscht (Safari nach Wochen ohne Nutzung) | Einstellungen › „Dauerhaft speichern erlauben“; angemeldet liegt alles zusätzlich in Nexus. |
| iPad: Finger zeichnet nicht | Nach der ersten Pencil-Berührung zeichnet nur noch der Stift (Handballen-Schutz). Einstellungen › Eingabe › „Finger zeichnet auch“. |
| iPad: Seite zoomt oder verschiebt sich | Als App vom Home-Bildschirm starten; in Safari ggf. die Seite neu laden (der neue Viewport gilt erst nach dem Laden). |
| Nach einem Update alte Oberfläche | Service Worker lädt neue Version im Hintergrund – Seite einmal neu laden (bzw. App schließen und öffnen). |
| Schriften fehlen / Text sieht anders aus | Schriften liegen lokal unter `draw/fonts`. Die chinesische Handschrift „Xiaolai“ ist bewusst nicht enthalten (Größe); stattdessen wird die Systemschrift verwendet. |
| Export-PDF zu groß | Im Export-Dialog „Nur Auswahl“ oder Auflösung „1×“ wählen; eingebettete Fotos verkleinern. |
| Import: „keine gültige Zeichnungsdatei“ / „Unbekanntes Format“ | Nur `.nexusdraw`, `.excalidraw`, `nexus-diagram`-JSON und Bilder; höchstens 12 MB. Bei JSON von Claude die Fehlermeldung beachten (sie nennt das Feld). |
| Windows: SmartScreen-Warnung beim Setup | Setup ist (noch) nicht signiert: „Weitere Informationen“ › „Trotzdem ausführen“. Siehe Desktop-Doku. |
| Windows: Doppelklick auf `.nexusdraw` öffnet nichts | Setup erneut ausführen (legt die Zuordnung an) oder „Öffnen mit“ › Nexus Drawing Studio. |
| MCP: „Keine Quelle eingerichtet“ | `NEXUS_DRAW_TOKEN` und/oder `NEXUS_DRAW_DIR` in der Claude-Konfiguration setzen. |
| MCP: „Ungültiger Schlüssel.“ | Schlüssel falsch, abgelaufen oder widerrufen – neu erstellen. |
| MCP: `create_drawing` fehlt | `NEXUS_DRAW_ALLOW_WRITE=1` setzen und Schlüssel mit Recht „schreiben“ verwenden. |
| MCP: „Zu viele Schreibvorgänge“ | Grenze 120/Stunde je Schlüssel; später erneut. |

## Diagnose

- Sync-Fehler stehen im Tooltip des Status oben neben dem Titel, Kontofehler unter Einstellungen.
- Lokale Daten: Entwicklertools › Anwendung › IndexedDB › `nexus-drawing-studio`.
- Datenbank: `bash drawing-studio/tests/db/run.sh` gegen ein lokales Postgres prüft Migration und Rechte.
