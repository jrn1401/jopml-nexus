"""Gaming-Modus und Ressourcen-Grenzen für den KI-Netz-Worker.

Auf dem eigenen PC hat Spielen Vorrang vor freiwillig geteilter KI-Leistung. Der Wächter sagt dem Worker vor jeder
Abholung, ob er gerade Aufgaben annehmen darf:

- Pause-Datei ~/.ki-netz/pause (z. B. vom Creator-Suite-Spielmodus oder per Hand angelegt) → keine Aufgaben.
- Ein bekanntes Spiel läuft (Prozessliste; eigene Namen in ~/.ki-netz/games.txt, ein Name pro Zeile) → keine Aufgaben.
- Grafikkarte fremd ausgelastet (nvidia-smi, über der Grenze, während dieser Worker nichts rechnet) → keine Aufgaben.
- CPU-Last über der Grenze (nur Linux/macOS, Windows meldet keine Last) → keine Aufgaben.

Grenzen in ~/.ki-netz/limits.json: {"gpu_busy_pct": 60, "cpu_load_per_core": 0.85, "unload_on_game": true}.
Nur feste Programme mit festen Argumenten (tasklist, ps, nvidia-smi), keine Shell.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

DEFAULT_GAMES = {
    # Kleinbuchstaben, ohne .exe. Bewusst nur eindeutige Spielprozesse (keine Launcher wie steam.exe).
    "robloxplayerbeta", "fortniteclient-win64-shipping", "cs2", "valorant-win64-shipping", "gta5", "gta5_enhanced",
    "leagueoflegends", "league of legends", "overwatch", "rocketleague", "eldenring", "minecraft.windows",
    "r5apex", "destiny2", "eafc25", "eafc26", "cod", "helldivers2", "bg3", "witcher3", "cyberpunk2077",
}
DEFAULT_LIMITS = {"gpu_busy_pct": 60, "cpu_load_per_core": 0.85, "unload_on_game": True}


@dataclass
class GuardState:
    busy: bool
    reason: str = ""


def _run(args: list[str], timeout: float = 5) -> str:
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout, check=False).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def process_names() -> set[str]:
    """Laufende Prozessnamen in Kleinbuchstaben ohne .exe."""
    if os.name == "nt":
        out = _run(["tasklist", "/FO", "CSV", "/NH"])
        names = {line.split('","')[0].strip('"') for line in out.splitlines() if line.startswith('"')}
    else:
        out = _run(["ps", "-eo", "comm="])
        names = {Path(line.strip()).name for line in out.splitlines() if line.strip()}
    return {n.lower().removesuffix(".exe") for n in names if n}


def gpu_util_pct() -> int | None:
    out = _run(["nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"])
    vals = [int(v) for v in out.split() if v.strip().isdigit()]
    return max(vals) if vals else None


def cpu_load_per_core() -> float | None:
    if not hasattr(os, "getloadavg"):
        return None
    try:
        return os.getloadavg()[0] / max(1, os.cpu_count() or 1)
    except OSError:
        return None


class GamingGuard:
    def __init__(self, home: Path, procs=process_names, gpu=gpu_util_pct, cpu=cpu_load_per_core):
        self.home, self._procs, self._gpu, self._cpu = home, procs, gpu, cpu
        self.last: GuardState = GuardState(False)

    def limits(self) -> dict:
        f = self.home / "limits.json"
        cfg = dict(DEFAULT_LIMITS)
        try:
            data = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
            for k in DEFAULT_LIMITS:
                if k in data and isinstance(data[k], type(DEFAULT_LIMITS[k])):
                    cfg[k] = data[k]
        except (OSError, ValueError):
            pass
        return cfg

    def games(self) -> set[str]:
        f = self.home / "games.txt"
        extra = set()
        try:
            if f.exists():
                extra = {ln.strip().lower().removesuffix(".exe") for ln in f.read_text(encoding="utf-8").splitlines()
                         if ln.strip() and not ln.startswith("#")}
        except OSError:
            pass
        return DEFAULT_GAMES | extra

    def check(self, own_jobs: int = 0) -> GuardState:
        """Darf der Worker jetzt Aufgaben abholen? `own_jobs` = gerade laufende eigene Aufgaben."""
        lim = self.limits()
        if (self.home / "pause").exists():
            return self._set(GuardState(True, "pausiert (Pause-Datei)"))
        running = self._procs() & self.games()
        if running:
            return self._set(GuardState(True, f"Spiel läuft ({sorted(running)[0]})"))
        gpu = self._gpu()
        if own_jobs == 0 and gpu is not None and gpu >= int(lim["gpu_busy_pct"]):
            return self._set(GuardState(True, f"Grafikkarte belegt ({gpu} %)"))
        cpu = self._cpu()
        if cpu is not None and cpu >= float(lim["cpu_load_per_core"]):
            return self._set(GuardState(True, f"PC ausgelastet (Last {cpu:.2f} je Kern)"))
        return self._set(GuardState(False))

    def _set(self, st: GuardState) -> GuardState:
        self.changed = (st.busy != self.last.busy) or (st.reason != self.last.reason)
        self.became_game = st.busy and st.reason.startswith("Spiel") and not self.last.reason.startswith("Spiel")
        self.last = st
        return st


if __name__ == "__main__":  # Prüfen: python3 agent/gaming_guard.py
    g = GamingGuard(Path(os.environ.get("KI_NETZ_HOME", Path.home() / ".ki-netz")))
    s = g.check()
    print(json.dumps({"busy": s.busy, "reason": s.reason, "gpu": gpu_util_pct(), "limits": g.limits()}, ensure_ascii=False))
    sys.exit(0)
