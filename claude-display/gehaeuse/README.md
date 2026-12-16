# Gehäuse für das Claude-Status-Display

Sechs Druckteile für CYD (ESP32-2432S028R), 3× KY-004, Mini-Steckbrett und Akkuhalter diymore V8.
Außenmaß 128 × 104 × 54 mm, Ständer neigt 15° nach hinten.

| Datei | Teil |
|---|---|
| `druck/1_frontschale.stl` | Front mit Fenster, Schraubdomen, Taster-Taschen |
| `druck/2_rueckdeckel.stl` | Deckel mit Akku-Schienen, Steckbrett-Tasche, Stützen |
| `druck/3_taste_*.stl` | drei Tastenkappen (‹, an/aus, ›) |
| `druck/4_staender.stl` | Keil-Ständer |

Druck: FDM, PETG (oder PLA), 0,2 mm, 20–25 % Füllung, 3 Wände, ohne Stützen. Die Teile liegen schon richtig herum.
Schrauben: 4× M3×6 (Display), 4× M3×10 (Deckel), selbstschneidend in die 2,6-mm-Löcher.

Vor dem Druck die vier Maße prüfen: Glasdicke ≤ 5,0 mm, Akkuhalter ≤ 103 × 50 mm,
Höhe Halter mit Akkus ≤ 27 mm, Taster-Höhe 4,3–5,7 mm.

`ansicht/` enthält dieselben Teile plus vereinfachte Elektronik in Montage-Lage für die 3D-Ansicht.

Neu erzeugen: `pip install manifold3d trimesh numpy` und `python3 gehaeuse.py`.
