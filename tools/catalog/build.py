#!/usr/bin/env python3
"""Erzeugt aus catalog/skills.json die Skill-Dateien skills/<id>/SKILL.md (einheitlich, 13 Abschnitte)
und packt jeden Skill als skills/<id>.zip. Handgeschriebene Skills (generated=false) werden nur gezippt.

Aufruf:  python3 tools/catalog/build.py           (schreibt)
         python3 tools/catalog/build.py --check   (prüft nur, ob alles aktuell ist – für CI)
"""
import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "catalog" / "skills.json"
SKILLS = ROOT / "skills"
# Feste Zeit in den ZIPs, damit gleiche Eingabe = gleiche Datei (prüfbar mit --check)
ZIP_TIME = (2026, 12, 17, 0, 0, 0)


def bullets(items):
    return "\n".join(f"- {x}" for x in items if x and x != "-") or "- (keine)"


def render(s, by_id):
    q = '"'
    lines = [
        "---",
        f"name: {s['id']}",
        f"description: {q}{s['description'].replace(q, chr(39))}{q}",
        "---",
        "",
        f"# {s['title']}",
        "",
        f"<!-- Erzeugt aus catalog/skills.json mit tools/catalog/build.py – dort ändern, nicht hier. Version {s['version']} -->",
        "",
        "## 1. Zweck",
        s["purpose"],
        "",
        "## 2. Wann verwenden",
        f"Bei Aufträgen mit Wörtern wie: {', '.join(s['triggers'])}.",
        "",
        "## 3. Wann nicht",
        s.get("when_not") or "-",
        "",
        "## 4. Eingaben",
        bullets(s.get("inputs", [])),
        "",
        "## 5. Vorgehen",
        "\n".join(f"{i}. {x}" for i, x in enumerate(s["steps"], 1)),
        "",
        "## 6. Regeln",
        bullets(s["rules"]),
        "",
        "## 7. Sicherheit",
        bullets(s["security"]),
        "",
        "## 8. Prüfung und Tests",
        bullets(s["checks"]),
        "",
        "## 9. Ergebnis",
        s["output"],
        "",
        "## 10. Zusammenspiel",
        f"- Zieht mit: {', '.join(s['implies']) or '–'}",
        f"- Ersetzt bzw. fasst zusammen: {', '.join(s['aliases']) or '–'}",
        f"- Gehört zu: {s['area']}",
        "",
        "## 11. Statusbegriffe",
        "Ergebnisse immer mit genau einem Status melden: geplant · implementiert · getestet · integriert · deployed · produktiv verifiziert.",
        "Nie behaupten, etwas laufe, wenn es nicht ausgeführt und geprüft wurde.",
        "",
        "## 12. Grenzen",
        s["limits"],
        "",
        "## 13. Pflege",
        f"Version {s['version']}. Änderungen in catalog/skills.json, dann `python3 tools/catalog/build.py`. "
        "Neue Skills nur, wenn kein bestehender passt (keine doppelten Systeme).",
        "",
    ]
    for i in s["implies"]:
        if i not in by_id:
            raise SystemExit(f"{s['id']}: implies {i} unbekannt")
    return "\n".join(lines)


def zip_bytes(folder: Path):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for f in sorted(folder.rglob("*")):
            if f.is_file():
                info = zipfile.ZipInfo(f"{folder.name}/{f.relative_to(folder).as_posix()}", ZIP_TIME)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, f.read_bytes())
    return buf.getvalue()


def main(check=False):
    data = json.loads(CATALOG.read_text(encoding="utf-8"))
    by_id = {s["id"]: s for s in data["skills"]}
    stale = []

    def put(path: Path, content: bytes):
        if path.exists() and path.read_bytes() == content:
            return
        stale.append(str(path.relative_to(ROOT)))
        if not check:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(content)

    for s in data["skills"]:
        folder = SKILLS / s["id"]
        if s.get("generated", True):
            put(folder / "SKILL.md", render(s, by_id).encode("utf-8"))
        elif not (folder / "SKILL.md").exists():
            raise SystemExit(f"{s['id']}: handgeschriebene SKILL.md fehlt")
        if not check or folder.exists():
            put(SKILLS / f"{s['id']}.zip", zip_bytes(folder))
    if check and stale:
        print("Nicht aktuell (python3 tools/catalog/build.py ausführen):\n  " + "\n  ".join(stale))
        return 1
    print(f"{len(data['skills'])} Skills {'geprüft' if check else 'gebaut'}, {len(stale)} Datei(en) {'veraltet' if check else 'geschrieben'}.")
    return 0


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv))
