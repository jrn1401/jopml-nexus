# Claude-Makropad (Raspberry Pi Pico, 4 Tasten, ohne Löten)

| Taste | Name | Was passiert |
|---|---|---|
| 1 | Freigeben | Enter: bestätigt im Erlaubnis-Dialog von Claude Code die markierte Option („Yes“) |
| 2 | Stopp | Esc: unterbricht Claude |
| 3 | Modus | Umschalt+Tab: wechselt den Modus (normal, Auto-Accept, Plan) |
| 4 | Kompakt | tippt `/compact` und Enter |

Die Tastendrücke gehen ins **aktive Fenster**: vorher einmal ins Claude-Code-Fenster klicken.
„Freigeben“ ist ein normales Enter. Außerhalb eines Dialogs schickt es ab, was gerade in der Eingabe steht.

## Teile
Pico (H/WH mit Stiftleisten, sonst muss gelötet werden), 4× KY-004 (übrig aus dem Display-Set),
1 Mini-Steckbrett, Steckkabel F-F/F-M, USB-Kabel Micro-USB (haben alle Pico-Modelle).

## Schritt 1: CircuitPython aufspielen
1. Auf circuitpython.org/downloads das Board wählen: „Raspberry Pi Pico“, „Pico W“, „Pico 2“ oder „Pico 2 W“ – genau deins.
2. Die .uf2-Datei (neueste stabile Version) laden.
3. Taste BOOTSEL am Pico gedrückt halten, USB einstecken, loslassen. Es erscheint ein Laufwerk RPI-RP2 (bzw. RP2350).
4. Die .uf2-Datei darauf ziehen. Der Pico startet neu, jetzt heißt das Laufwerk CIRCUITPY.

## Schritt 2: Bibliothek
1. Auf circuitpython.org/libraries das „Bundle“ passend zur CircuitPython-Hauptversion laden (z. B. 9.x oder 10.x).
2. Entpacken, aus dem Ordner `lib` den Ordner `adafruit_hid` nach `CIRCUITPY/lib/` kopieren.

## Schritt 3: Programm
`code.py` aus diesem Ordner auf CIRCUITPY kopieren (die vorhandene überschreiben). Läuft sofort.

## Schritt 4: Verkabeln (Pico vorher abziehen)
Pico ins Steckbrett stecken (über die Mittelrille). Steckbrett-Reihe A = 3V3, Reihe B = GND.

| Pico-Pin | Ziel |
|---|---|
| Pin 36 3V3(OUT) | Reihe A → alle vier Taster „+“ |
| Pin 38 GND | Reihe B → alle vier Taster „−“ |
| Pin 4 GP2 | Taster 1 „S“ (Freigeben) |
| Pin 5 GP3 | Taster 2 „S“ (Stopp) |
| Pin 6 GP4 | Taster 3 „S“ (Modus) |
| Pin 7 GP5 | Taster 4 „S“ (Kompakt) |

Pin 1 ist links oben, wenn der USB-Anschluss nach oben zeigt; die Nummern stehen auch auf der Rückseite.

## Schritt 5: Testen
Editor öffnen, Taste 4 drücken: es muss `/compact` erscheinen. Die LED auf dem Pico blinkt bei jedem Druck.
Steht dort `&compact`, ist am PC eine US-Tastatur eingestellt: in `code.py` `Keycode.SHIFT, Keycode.SEVEN` durch `Keycode.FORWARD_SLASH` ersetzen.
