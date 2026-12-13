# Drawing Studio – iPad

## Installieren

Safari › **https://jrn1401.github.io/jopml-nexus/draw/** › Teilen › „Zum Home-Bildschirm“.
Die App startet dann im Vollbild, funktioniert offline (Service Worker) und behält Zeichnungen lokal.
Tipp: Einstellungen › „Dauerhaft speichern erlauben“, damit Safari den lokalen Speicher nicht aufräumt;
angemeldet liegt zusätzlich alles in Nexus.

## Apple Pencil und Finger

- **Automatik (Standard):** Sobald der Pencil einmal auf die Fläche tippt, zeichnet nur noch der Stift.
  Finger verschieben und zoomen dann nur – **Handballen-Schutz**. Ohne Pencil zeichnet der Finger.
- Einstellbar unter Einstellungen › Eingabe: „Automatisch“, „Nur Stift zeichnet“, „Finger zeichnet auch“, sowie
  rechts in den Eigenschaften „Nur Stift zeichnet (Handballen-Schutz)“.
- **Druck:** Der Pencil-Druck steuert die Strichstärke (Freihand), mit Glättung.
- **Zwei Finger:** zoomen und verschieben, ohne zu zeichnen.
- Eingaben laufen ausschließlich über Pointer Events; Touch- und Maus-Ersatzereignisse werden nicht zusätzlich
  verarbeitet, dadurch gibt es keine doppelten Striche.
- Die Seite selbst zoomt nicht mit (`user-scalable=no`, `touch-action: none` auf der Fläche), Safari-Gesten
  verschieben die Oberfläche nicht.

## Oberfläche

- Querformat: Werkzeugleiste links, Eigenschaften rechts (ein-/ausklappbar), Zeichenfläche dazwischen.
- Hochformat und kleine Bildschirme: Eigenschaften als ausklappbares Feld, Kopfleiste kompakt (nur Symbole),
  Knöpfe mindestens 36–44 px groß.
- Bildschirmtastatur schiebt die Oberfläche statt sie zu verdecken (`interactive-widget=resizes-content`).
- Sicherer Bereich (Notch, Home-Leiste) wird berücksichtigt (`viewport-fit=cover`).

## Getestet

Playwright mit Chromium in iPad-Pro-11-Emulation (quer und hoch) und iPhone 13: Stift zeichnet genau einen Strich
mit Druck, danach zeichnet der Finger nicht; Finger allein zeichnet genau einen Strich; Zwei-Finger-Zoom zeichnet nichts;
Seite zoomt nicht; alle Knöpfe sichtbar, keine horizontale Überbreite.

**Nicht getestet:** echtes iPad mit Safari und echtem Apple Pencil (in dieser Umgebung nicht verfügbar). Bitte
einmal auf dem Gerät prüfen; Auffälligkeiten unter [Fehlerbehebung](DRAWING_STUDIO_TROUBLESHOOTING.md).
