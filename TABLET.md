# Nachttisch-Tablet

Ein altes Fire-Tablet hängt magnetisch am Nachttisch und zeigt nur Nexus-Ansichten:

| Ansicht | Inhalt |
|---|---|
| Daueranzeige (gedimmt) | Uhrzeit, nächster Wecker, Claude-Status, Nexus-Status, neue Nachrichten. Tippen weckt und zeigt die zuletzt angesehene Ansicht |
| 1 Wecker & Timer | Wecker mit Wochentagen und Schlummern (9 min), Timer mit Schnellwahl |
| 2 Claude | Status, Fortschritt, Kontingent 5 h / 7 Tage, laufende Prozesse, Hinweise |
| 3 Nexus | Projekte, Geräte online, Events, Fehler, KI-Verbrauch, offene Aufgaben, Benachrichtigungen |
| 4 Streaming | YouTube, Prime Video, Netflix, Disney+, Twitch |

Zwischen den Ansichten wischen. Unten: **KI fragen** (Nexus-Assistent, nur Tippen, kein Mikrofon), **Dimmen**, **⚙** (nach wie vielen Sekunden gedimmt wird, Standard 90).

Adresse: `https://jrn1401.github.io/jopml-nexus/tablet.html` · Vorschau ohne Anmeldung: `…/tablet.html#demo`

## Einrichten

1. **Strom** (siehe unten) klären, Tablet ins WLAN.
2. Im Browser `https://jrn1401.github.io/jopml-nexus/` öffnen und mit Google anmelden.
3. `…/tablet.html` öffnen. Für die Claude-Ansicht einmal den **Display-Schlüssel** einfügen (Nexus › Apps › Claude Code › Schlüssel › Display-Schlüssel erzeugen). Er kann nur lesen.
4. Einmal auf den Bildschirm tippen: erst danach darf der Browser den Weckton abspielen.

### Besser als Kiosk (empfohlen): Fully Kiosk Browser

Fully Kiosk Browser hält den Bildschirm an, startet nach einem Neustart von selbst und erlaubt der Seite, die echte Helligkeit zu steuern (gedimmt = Helligkeit 5, wach = 180).

- Start-URL: `https://jrn1401.github.io/jopml-nexus/tablet.html`
- Einstellungen: *Keep Screen On* an, *JavaScript Interface* an (sonst wird nur die Seite dunkel, nicht das Display), *Launch on Boot* an
- Anmeldung: in Fully einmal `…/jopml-nexus/` öffnen und anmelden. Lässt Google die Anmeldung dort nicht zu, im Silk-Browser bleiben.

Alt: Wenn Nexus im Browser nicht lädt, ist der Browser zu alt. Dann Silk über den Appstore aktualisieren bzw. in Fully den aktuellsten Android System WebView nutzen.

## Mikrofon und Kamera aus

- Die Seite selbst sperrt Spracheingabe und Kamera-/Mikrofonzugriff, der KI-Assistent hat hier keinen Mikrofonknopf.
- Am Tablet zusätzlich: Einstellungen › Apps › Silk bzw. Fully › Berechtigungen › Mikrofon und Kamera **verweigern**. Alexa-Freisprechen (falls vorhanden) ausschalten.
- Kamera abkleben.

## Strom bei kaputtem Akku

Viele Fire-Tablets starten mit totem Akku auch am Kabel nicht oder gehen beim Einschalten sofort wieder aus. Drei Wege, vom einfachsten zum bastligsten:

1. **Neuer Akku** (meist 10–25 €): Modell unter Einstellungen › Geräteoptionen › Über (z. B. „Fire HD 8 (8. Generation)“), dann nach „<Modell> Akku Ersatz“ suchen. Danach einfach am USB-Netzteil lassen.
2. **Am Netzteil probieren**: Original-Netzteil (mind. 2 A) anschließen, 30 Minuten laden lassen, dann einschalten. Läuft es stabil, reicht das. Eine Powerbank direkt am Micro-USB geht genauso, sie wird dann eben zum Akku.
3. **Akku-Ersatzschaltung („battery eliminator“)**: Akku raus, ein kleiner Spannungswandler liefert ca. 4 V direkt an den Akkustecker. Braucht Löten. In der Home-Assistant-Community gibt es dafür Anleitungen für Fire-Tablets.

**Sicherheit:** Ist der alte Akku aufgebläht (Gehäuse wölbt sich), sofort ausbauen und zum Wertstoffhof bringen, nicht dauerhaft am Strom lassen.

## Wenig Strom

- Schwarzer Hintergrund, gedimmte Daueranzeige, Abfrage Claude alle 15 s und Nexus alle 60 s.
- Am Tablet: automatische Helligkeit aus, „Sonderangebote“ auf dem Sperrbildschirm abschalten, nicht benötigte Apps deinstallieren.

## Magnethalter

Metallplatte am Nachttisch, auf die Tablet-Rückseite ein flaches Magnetpad (z. B. Handy-Autohalter-Plättchen) kleben. Micro-USB-Kabel mit Winkelstecker hält am saubersten.

## Grenzen

- Wecker klingeln nur, solange die Seite offen ist (in Fully Kiosk ist sie das immer). Für wichtige Termine trotzdem einen zweiten Wecker stellen.
- Streaming-Kacheln öffnen die Websites. Ob Netflix & Co. im Browser des alten Tablets abspielen, hängt vom Gerät ab; sonst die Apps aus dem Appstore nehmen.
- Die Nexus-Ansicht braucht eine Admin-Anmeldung auf dem Tablet. Wer das Tablet in die Hand nimmt, sieht also deine Nexus-Übersicht.
