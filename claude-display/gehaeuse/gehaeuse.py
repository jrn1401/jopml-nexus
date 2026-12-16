"""Claude-Status-Display: Gehäuse (3D-Druck) und vereinfachte Bauteile für die 3D-Ansicht.

Koordinaten (Zusammenbau): X nach rechts, Y nach oben (Blick auf den Bildschirm),
Z = Tiefe, 0 = Vorderseite, wächst nach hinten. Alle Maße in mm.

Ausgabe:
  druck/*.stl     -> Druckteile in Druck-Lage (für Craftcloud & Co.)
  ansicht/*.stl   -> alle Teile in Einbaulage (für die 3D-Ansicht, Z gespiegelt: +Z zum Betrachter)
"""
import json
import math
import os
import sys

import numpy as np
import trimesh
from manifold3d import CrossSection, JoinType, Manifold

SEG = 64
OUT = os.path.dirname(os.path.abspath(__file__))

# ---------------- Grundmaße ----------------
W, H, D = 128.0, 104.0, 54.0      # außen
T = 2.4                           # Wand
R = 8.0                           # Eckenradius
BACK = 2.4                        # Rückdeckel-Dicke
ZB = D - BACK                     # Innenseite Rückdeckel = Hinterkante Frontschale (51.6)
IX, IY = W / 2 - T, H / 2 - T     # Innenhälften (61.6, 49.6)

# CYD (ESP32-2432S028R): 86 x 50, Löcher 4 mm vom Rand (78 x 42), Ø3.2
CYD_W, CYD_H = 86.0, 50.0
CYD_X0 = -IX + 1.0                # USB-Kante links, 1 mm Luft zur Wand
CYD_CY = 10.0                     # Mitte Y
CYD_Y0 = CYD_CY - CYD_H / 2
Z_PCB = 7.4                       # Vorderseite Platine (Glas + Touch ~4.2 -> 0.8 Luft)
HOLES = [(CYD_X0 + x, CYD_Y0 + y) for x in (4.0, 82.0) for y in (4.0, 46.0)]
# Sichtbarer Bereich 57.6 x 43.2, Mitte 44.7 mm von der USB-Kante (breiter Glasrand an der USB-Seite)
WIN_CX, WIN_CY = CYD_X0 + 44.7, CYD_CY
WIN_W, WIN_H = 60.6, 45.6

# Taster KY-004: 19.2 x 14.9, Taster 6x6 (Höhe ~5), Stifte links
MOD_W, MOD_H = 19.2, 14.9
MOD_X0 = 33.0
SW_X = MOD_X0 + 10.4              # Tastermitte X
MOD_YS = [CYD_CY + 17.5, CYD_CY, CYD_CY - 17.5]
Z_MOD = 16.0                      # Bauteilseite der Taster-Platine
SW_H = 5.0
PLUNGER_GAP = 0.8

# 18650 Battery Shield V8 (ca. 100 x 48 x 21), Anschlüsse links
BAY_X0, BAY_X1 = -IX, 42.4
BAY_Y0, BAY_Y1 = -11.0, 40.0
RAIL_H = 5.0

# Breadboard ELEGOO 170: 45 x 34.5 x 9.5
BB_X0, BB_X1 = -52.0, -6.0
BB_Y0, BB_Y1 = -48.0, -12.5

BOSSES = [(sx * 58.0, sy * 46.0) for sx in (-1, 1) for sy in (-1, 1)]


def rrect(w, h, r, seg=SEG):
    r = min(r, w / 2 - 0.01, h / 2 - 0.01)
    return CrossSection.square([w - 2 * r, h - 2 * r], center=True).offset(r, JoinType.Round, 2.0, seg)


def prism(cs, z0, z1):
    return Manifold.extrude(cs, z1 - z0).translate([0, 0, z0])


def box(x0, x1, y0, y1, z0, z1):
    return Manifold.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0])


def cyl(x, y, z0, z1, d, seg=48):
    return Manifold.cylinder(z1 - z0, d / 2, d / 2, seg).translate([x, y, z0])


def at(cs, x, y):
    return cs.translate([x, y])


# ---------------- Frontschale ----------------
def front_shell():
    bevel = 1.6
    outer = Manifold.batch_hull([
        prism(rrect(W - 2 * bevel, H - 2 * bevel, R - bevel), 0, 0.01),
        prism(rrect(W, H, R), bevel, ZB),
    ])
    inner = prism(rrect(W - 2 * T, H - 2 * T, R - T), T, ZB + 1)
    shell = outer - inner

    # Fenster mit Fase
    win = Manifold.batch_hull([
        prism(at(rrect(WIN_W + 2.4, WIN_H + 2.4, 2.6), WIN_CX, WIN_CY), -0.1, 0.0),
        prism(at(rrect(WIN_W, WIN_H, 1.5), WIN_CX, WIN_CY), 1.2, T + 0.1),
    ])
    shell -= win

    # Mulde für die Knopfleiste
    pill = prism(at(rrect(15.2, (MOD_YS[0] - MOD_YS[2]) + 19.0, 7.6), SW_X, CYD_CY), -0.1, 0.8)
    shell -= pill

    # Schraubdome für den Rückdeckel
    for x, y in BOSSES:
        shell += cyl(x, y, T - 0.1, ZB, 8.0)
        shell -= cyl(x, y, ZB - 14, ZB + 0.1, 2.6)

    # Platinen-Dome für das Display (M3 x 6)
    for x, y in HOLES:
        shell += cyl(x, y, T - 0.1, Z_PCB, 6.5)
        shell -= cyl(x, y, Z_PCB - 4.6, Z_PCB + 0.1, 2.6)

    # Taster: Löcher, Taschen, Anschläge
    for y in MOD_YS:
        shell -= cyl(SW_X, y, -1, T + 0.1, 7.6)
        cx = MOD_X0 + MOD_W / 2
        iw, ih = MOD_W + 0.6, MOD_H + 0.5
        frame = box(cx - iw / 2 - 1.6, cx + iw / 2 + 1.6, y - ih / 2 - 1.6, y + ih / 2 + 1.6, T - 0.1, Z_MOD + 1.0)
        frame -= box(cx - iw / 2, cx + iw / 2, y - ih / 2, y + ih / 2, T - 1, Z_MOD + 2)
        frame -= box(cx - iw / 2 - 2, cx - iw / 2 + 0.01, y - ih / 2 + 0.6, y + ih / 2 - 0.6, Z_MOD - 4, Z_MOD + 2)  # links offen für Stifte
        # Anschlagleisten oben/unten (1 mm breit) auf Höhe der Bauteilseite
        lip = box(cx - iw / 2 + 2.0, cx + iw / 2, y + ih / 2 - 1.0, y + ih / 2, Z_MOD - 1.5, Z_MOD)
        lip += box(cx - iw / 2 + 2.0, cx + iw / 2, y - ih / 2, y - ih / 2 + 1.0, Z_MOD - 1.5, Z_MOD)
        shell += frame + lip

    # Öffnung USB des Displays (linke Wand)
    usb_r = Manifold.batch_hull([cyl(0, 0, 0, 1, 10.0).rotate([0, 90, 0]).translate([-W / 2 - 1, -3.0 + 5, 10.8]),
                                 cyl(0, 0, 0, 1, 10.0).rotate([0, 90, 0]).translate([-W / 2 - 1, 23.0 - 5, 10.8]),
                                 cyl(0, 0, 0, 1, 10.0).rotate([0, 90, 0]).translate([-IX + 0.5, -3.0 + 5, 10.8]),
                                 cyl(0, 0, 0, 1, 10.0).rotate([0, 90, 0]).translate([-IX + 0.5, 23.0 - 5, 10.8])])
    shell -= usb_r

    # Fenster für Akkuhalter-Anschlüsse und Schalter (linke Wand, hinten offen)
    shell -= box(-W / 2 - 1, -IX + 2.5, -8.0, 37.0, 33.5, ZB + 1)
    return shell


# ---------------- Rückdeckel (Einbaulage) ----------------
def back_cover():
    plate = prism(rrect(W, H, R), ZB, D)
    clear = 0.35
    lip = prism(rrect(W - 2 * T - 2 * clear, H - 2 * T - 2 * clear, R - T), ZB - 3.0, ZB + 0.01)
    lip -= prism(rrect(W - 2 * T - 2 * clear - 3.2, H - 2 * T - 2 * clear - 3.2, R - T - 1.6), ZB - 4, ZB + 1)
    lip -= box(-W / 2, -IX + 6, -8.0, 37.0, ZB - 4, ZB + 1)          # Lücke am Akku-Fenster
    for x, y in BOSSES:                                              # Lücken an den Domen
        lip -= cyl(x, y, ZB - 4, ZB + 1, 9.5)
    cover = plate + lip

    for x, y in BOSSES:
        cover -= cyl(x, y, ZB - 1, D + 1, 3.4)
        cover -= cyl(x, y, D - 1.0, D + 1, 6.4)

    # Akku-Schienen und Anschlag
    for yr in (BAY_Y0 + 9.0, BAY_Y1 - 9.0):
        cover += box(BAY_X0 + 4, BAY_X1 - 6, yr - 2, yr + 2, ZB - RAIL_H, ZB + 0.1)
    cover += box(BAY_X1, BAY_X1 + 2, BAY_Y0 + 4, BAY_Y1 - 4, ZB - 12, ZB + 0.1)
    cover += box(BAY_X0 + 10, BAY_X1 - 10, BAY_Y1 + 0.5, BAY_Y1 + 2.0, ZB - 8, ZB + 0.1)

    # Breadboard-Tasche
    bb = box(BB_X0 - 1.5, BB_X1 + 1.5, BB_Y0 - 1.5, BB_Y1 + 1.5, ZB - 4, ZB + 0.1)
    bb -= box(BB_X0, BB_X1, BB_Y0, BB_Y1, ZB - 5, ZB + 1)
    cover += bb

    # Stützen hinter den Tastern
    for y in MOD_YS:
        cover += cyl(MOD_X0 + 16.0, y, Z_MOD + 1.6 + 0.2, ZB + 0.1, 6.0)

    # Lüftungsschlitze
    for i in range(6):
        x = 14 + i * 6.0
        cover -= Manifold.batch_hull([cyl(x, -16, ZB - 1, D + 1, 2.6), cyl(x, -42, ZB - 1, D + 1, 2.6)])
    return cover


# ---------------- Tastenkappen ----------------
def icon(kind):
    """2D-Symbol, Mitte 0,0, ca. 4 mm groß."""
    if kind == "links":
        return CrossSection.hull_points([[1.2, 2.2], [1.2, -2.2], [-1.6, 0]]) - CrossSection.hull_points([[1.3, 1.0], [1.3, -1.0], [0.0, 0]])
    if kind == "rechts":
        return CrossSection.hull_points([[-1.2, 2.2], [-1.2, -2.2], [1.6, 0]]) - CrossSection.hull_points([[-1.3, 1.0], [-1.3, -1.0], [0.0, 0]])
    ring = CrossSection.circle(2.1, 48) - CrossSection.circle(1.35, 48)
    ring -= CrossSection.square([1.6, 2.6], center=True).translate([0, 1.4])
    bar = CrossSection.square([0.75, 2.4], center=True).translate([0, 1.1])
    return ring + bar


def plunger(kind, y):
    """Einbaulage: Front (Z=-2) bis zum Taster."""
    z_front = -2.0
    z_end = Z_MOD - SW_H - PLUNGER_GAP
    p = cyl(SW_X, y, z_front + 0.6, T, 7.0)
    p += Manifold.batch_hull([cyl(SW_X, y, z_front, z_front + 0.01, 5.8), cyl(SW_X, y, z_front + 0.6, z_front + 0.61, 7.0)])
    p += Manifold.batch_hull([cyl(SW_X, y, T, T + 0.01, 7.0), cyl(SW_X, y, T + 1.7, T + 2.6, 10.4)])  # Kragen hinter der Wand
    p += cyl(SW_X, y, T + 2.5, z_end, 5.0)         # Stößel bis kurz vor den Taster
    p -= prism(icon(kind).translate([SW_X, y]), z_front - 0.1, z_front + 0.5)
    return p


# ---------------- Ständer ----------------
def stand():
    """Keil: vorne höher, hinten Anschlag. Gerät kippt 15° nach hinten.
    Profil in XY: X = Tiefe (0 = vorne), Y = Höhe; extrudiert in Z (Breite)."""
    tilt = math.radians(15)
    rise = D * math.tan(tilt)
    wid = 100.0
    pts = [[0, 0], [D + 8, 0], [D + 8, 18], [D + 0.6, 18], [D + 0.6, 6], [0, 6 + rise]]
    wedge = Manifold.extrude(CrossSection([pts]), wid).translate([0, 0, -wid / 2])
    hole = CrossSection([[[6, 3], [D - 6, 3], [D - 6, 4], [6, 4 + rise * 0.78]]])
    wedge -= Manifold.extrude(hole, wid - 16).translate([0, 0, -(wid - 16) / 2])
    # Gummifuß-Mulden unten (optional)
    for x in (8, D):
        for z in (-wid / 2 + 10, wid / 2 - 10):
            wedge -= Manifold.cylinder(1.0, 4.2, 4.2, 32).rotate([-90, 0, 0]).translate([x, -0.01, z])
    return wedge


# ---------------- vereinfachte Bauteile (nur Ansicht) ----------------
def cyd_model():
    pcb = box(CYD_X0, CYD_X0 + CYD_W, CYD_Y0, CYD_Y0 + CYD_H, Z_PCB, Z_PCB + 1.6)
    for x, y in HOLES:
        pcb -= cyl(x, y, Z_PCB - 1, Z_PCB + 3, 3.2)
    glass = box(CYD_X0 + 8.7, CYD_X0 + 77.6, CYD_Y0, CYD_Y0 + CYD_H, Z_PCB - 4.2, Z_PCB)
    esp = box(CYD_X0 + 30, CYD_X0 + 48, CYD_Y0 + 10, CYD_Y0 + 35.5, Z_PCB + 1.6, Z_PCB + 4.8)
    usb = box(CYD_X0 - 0.5, CYD_X0 + 5.5, CYD_Y0 + 30.9, CYD_Y0 + 38.9, Z_PCB + 1.6, Z_PCB + 4.5)
    return {"cyd_platine": pcb + esp + usb, "cyd_glas": glass}


def screen_model():
    return box(WIN_CX - 28.8, WIN_CX + 28.8, WIN_CY - 21.6, WIN_CY + 21.6, Z_PCB - 4.25, Z_PCB - 4.15)


def modules_model():
    out = None
    for y in MOD_YS:
        p = box(MOD_X0, MOD_X0 + MOD_W, y - MOD_H / 2, y + MOD_H / 2, Z_MOD, Z_MOD + 1.6)
        sw = box(SW_X - 3, SW_X + 3, y - 3, y + 3, Z_MOD - 3.5, Z_MOD) + cyl(SW_X, y, Z_MOD - SW_H, Z_MOD - 3.4, 3.4)
        pins = None
        for k in (-2.54, 0, 2.54):
            pin = box(MOD_X0 - 8, MOD_X0 + 1, y + k - 0.32, y + k + 0.32, Z_MOD + 2.2, Z_MOD + 2.84)
            pins = pin if pins is None else pins + pin
        m = p + sw + pins
        out = m if out is None else out + m
    return out


def v8_model():
    x0, x1 = BAY_X0 + 1.0, BAY_X0 + 101.0
    y0, y1 = 2.0 + BAY_Y0 + 0.5, BAY_Y1 - 1.5
    zpcb = ZB - RAIL_H - 1.6
    pcb = box(x0, x1, y0, y1, zpcb, ZB - RAIL_H)
    usb = box(x0 - 0.5, x0 + 13, (y0 + y1) / 2 - 6.5, (y0 + y1) / 2 + 6.5, zpcb - 7, zpcb)
    holder = box(x0 + 22, x1 - 3, y0 + 1, y1 - 1, zpcb - 3, zpcb)
    cells = None
    for yc in ((y0 + y1) / 2 - 10.5, (y0 + y1) / 2 + 10.5):
        c = Manifold.cylinder(65, 9.25, 9.25, 48).rotate([0, 90, 0]).translate([x0 + 28, yc, zpcb - 3 - 9.25])
        cells = c if cells is None else cells + c
    return {"akkuhalter": pcb + usb + holder, "akkus": cells}


def breadboard_model():
    return box(BB_X0 + 0.5, BB_X1 - 0.5, BB_Y0 + 0.5, BB_Y1 - 0.5, ZB - 9.5, ZB)


# ---------------- Export ----------------
def to_trimesh(man):
    mesh = man.to_mesh()
    v = np.asarray(mesh.vert_properties)[:, :3]
    f = np.asarray(mesh.tri_verts)
    return trimesh.Trimesh(vertices=v, faces=f, process=False)


def export(man, path, flip_view=False):
    tm = to_trimesh(man)
    if flip_view:
        tm.vertices[:, 2] *= -1
        tm.invert()
    tm.export(path)
    return tm


def main():
    os.makedirs(os.path.join(OUT, "druck"), exist_ok=True)
    os.makedirs(os.path.join(OUT, "ansicht"), exist_ok=True)

    shell = front_shell()
    cover = back_cover()
    kinds = ["links", "power", "rechts"]
    plungers = {k: plunger(k, y) for k, y in zip(kinds, MOD_YS)}
    st = stand()

    parts_view = {
        "frontschale": shell,
        "rueckdeckel": cover,
        "taste_links": plungers["links"],
        "taste_power": plungers["power"],
        "taste_rechts": plungers["rechts"],
        "breadboard": breadboard_model(),
        "taster_module": modules_model(),
        "bildschirm": screen_model(),
    }
    parts_view.update(cyd_model())
    parts_view.update(v8_model())
    # Ständer in Einbaulage: unter dem Gehäuse (Ansicht ohne Neigung)
    parts_view["staender"] = st.transform([[0, 0, 1, 0], [0, 1, 0, -H / 2 - 6.0], [1, 0, 0, 0]])

    info = {}
    for name, man in parts_view.items():
        tm = export(man, os.path.join(OUT, "ansicht", f"{name}.stl"), flip_view=True)
        b = man.bounding_box()
        info[name] = {"tri": int(len(tm.faces)), "bbox": [round(x, 2) for x in b], "vol_cm3": round(man.volume() / 1000, 2)}

    # Druck-Lagen
    export(shell, os.path.join(OUT, "druck", "1_frontschale.stl"))                       # Front nach unten
    export(cover.mirror([0, 0, 1]).translate([0, 0, D]), os.path.join(OUT, "druck", "2_rueckdeckel.stl"))
    for i, k in enumerate(kinds):
        p = plungers[k]
        bb = p.bounding_box()
        p = p.translate([-SW_X, -MOD_YS[i], -bb[2]])  # Symbol-Seite nach unten aufs Druckbett
        export(p, os.path.join(OUT, "druck", f"3_taste_{k}.stl"))
    stp = st.rotate([90, 0, 0])
    bb = stp.bounding_box()
    export(stp.translate([-bb[0], -bb[1], -bb[2]]), os.path.join(OUT, "druck", "4_staender.stl"))

    for name in ("frontschale", "rueckdeckel", "staender"):
        print(name, info[name])
    print(json.dumps({k: v["bbox"] for k, v in info.items()}, indent=0))
    with open(os.path.join(OUT, "ansicht", "info.json"), "w") as fh:
        json.dump(info, fh, indent=1)


if __name__ == "__main__":
    main()
