"""Tests für den Gaming-Modus (ohne echte Prozesse/GPU): python3 -m unittest agent/test_gaming_guard.py"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import gaming_guard as gg  # noqa: E402
import ki_worker as kw  # noqa: E402


def guard(home, procs=(), gpu=None, cpu=None):
    return gg.GamingGuard(Path(home), procs=lambda: set(procs), gpu=lambda: gpu, cpu=lambda: cpu)


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_frei_wenn_nichts_laeuft(self):
        self.assertFalse(guard(self.home, {"explorer"}, gpu=5, cpu=0.1).check().busy)

    def test_spiel_pausiert(self):
        st = guard(self.home, {"robloxplayerbeta"}).check()
        self.assertTrue(st.busy)
        self.assertIn("Spiel", st.reason)

    def test_eigene_spieleliste(self):
        (self.home / "games.txt").write_text("# Kommentar\nMeinSpiel.exe\n", encoding="utf-8")
        self.assertTrue(guard(self.home, {"meinspiel"}).check().busy)

    def test_pause_datei(self):
        (self.home / "pause").write_text("", encoding="utf-8")
        self.assertIn("Pause", guard(self.home).check().reason)

    def test_gpu_fremd_belegt_nur_ohne_eigene_aufgabe(self):
        g = guard(self.home, gpu=95)
        self.assertTrue(g.check(own_jobs=0).busy)
        self.assertFalse(g.check(own_jobs=1).busy)  # eigene Rechnung lastet die GPU aus – kein Grund zu pausieren

    def test_grenzen_aus_datei(self):
        (self.home / "limits.json").write_text('{"gpu_busy_pct": 99, "cpu_load_per_core": "x"}', encoding="utf-8")
        g = guard(self.home, gpu=95, cpu=0.9)
        self.assertEqual(g.limits()["gpu_busy_pct"], 99)
        self.assertEqual(g.limits()["cpu_load_per_core"], 0.85)  # falscher Typ → Standard
        self.assertTrue(g.check().busy)  # CPU 0.9 ≥ 0.85
        self.assertIn("ausgelastet", g.last.reason)

    def test_wechsel_wird_erkannt(self):
        procs = {"cs2"}
        g = gg.GamingGuard(self.home, procs=lambda: procs, gpu=lambda: None, cpu=lambda: None)
        g.check()
        self.assertTrue(g.changed and g.became_game)
        g.check()
        self.assertFalse(g.changed)
        procs.clear()
        g.check()
        self.assertTrue(g.changed)
        self.assertFalse(g.last.busy)


class FakeApi:
    def __init__(self):
        self.calls = []

    def rpc(self, fn, **p):
        self.calls.append(fn)
        return {"id": "11111111-1111-1111-1111-111111111111", "kind": "chat"} if fn == "nx_ai_worker_claim" else None


class FakeOllama:
    def __init__(self):
        self.unloaded = []

    def models(self):
        return []

    def get(self, path):
        return {"models": [{"name": "qwen3.5:4b"}, {"name": "kaputt name"}]}

    def post(self, path, payload):
        self.unloaded.append(payload)
        return {}


class WorkerGamingTest(unittest.TestCase):
    def test_holt_keine_aufgaben_waehrend_spiel_und_entlaedt_modelle(self):
        with tempfile.TemporaryDirectory() as d:
            api, ol = FakeApi(), FakeOllama()
            w = kw.Worker(api, ol)
            w.cfg = {"max_parallel": 1}
            procs = {"robloxplayerbeta"}
            w.guard = gg.GamingGuard(Path(d), procs=lambda: procs, gpu=lambda: None, cpu=lambda: None)
            self.assertFalse(w.claim_once())
            self.assertNotIn("nx_ai_worker_claim", api.calls)
            self.assertEqual(ol.unloaded, [{"model": "qwen3.5:4b", "keep_alive": 0}])  # ungültiger Name ignoriert
            procs.clear()
            w.handle = lambda job: None  # Aufgabe nicht wirklich rechnen
            self.assertTrue(w.claim_once())
            self.assertIn("nx_ai_worker_claim", api.calls)

    def test_hello_meldet_gaming(self):
        with tempfile.TemporaryDirectory() as d:
            sent = {}

            class Api(FakeApi):
                def rpc(self, fn, **p):
                    sent.update(p)
                    return {}

            w = kw.Worker(Api(), FakeOllama())
            w.guard = gg.GamingGuard(Path(d), procs=lambda: {"cs2"}, gpu=lambda: None, cpu=lambda: None)
            w.guard.check()
            w.hello()
            self.assertTrue(sent["p_info"]["gaming"])
            self.assertIn("Spiel", sent["p_info"]["paused_reason"])


if __name__ == "__main__":
    unittest.main()
