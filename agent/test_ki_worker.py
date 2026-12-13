"""Tests für den KI-Netz-Worker (ohne Netz): python3 -m unittest agent/test_ki_worker.py"""
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ki_worker as kw  # noqa: E402

TOKEN = "nxw_" + "ab" * 24
U1 = "00000000-0000-0000-0000-0000000000b1"
U2 = "00000000-0000-0000-0000-0000000000b2"
J1 = "11111111-1111-1111-1111-111111111111"


class FakeApi:
    def __init__(self, jobs=None, archive=None):
        self.calls, self.jobs, self.archive, self.cancel_after = [], list(jobs or []), list(archive or []), None

    def rpc(self, fn, **p):
        self.calls.append((fn, p))
        if fn == "nx_ai_worker_hello":
            return {"name": "test", "role": "pc", "kinds": ["chat"], "max_parallel": 1, "poll_idle_s": 10, "poll_busy_s": 2}
        if fn == "nx_ai_worker_claim":
            return self.jobs.pop(0) if self.jobs else None
        if fn == "nx_ai_worker_progress":
            n = sum(1 for c in self.calls if c[0] == fn)
            return not (self.cancel_after and n >= self.cancel_after)
        if fn == "nx_ai_worker_archive_pull":
            out, self.archive = self.archive, []
            return out
        return True


class FakeOllama:
    def __init__(self, chunks=None):
        self.chunks, self.seen = chunks or [], []

    def models(self):
        return ["qwen3.5:4b"]

    def stream(self, path, payload):
        self.seen.append((path, payload))
        yield from self.chunks

    def post(self, path, payload):
        self.seen.append((path, payload))
        return {"embeddings": [[0.1, 0.2]]}


def chat_chunks(*parts):
    return [{"message": {"content": p}} for p in parts] + [{"done": True, "eval_count": 3}]


class WorkerTests(unittest.TestCase):
    def test_token_format(self):
        with self.assertRaises(SystemExit):
            kw.Api("geheim")
        with self.assertRaises(SystemExit):
            kw.Api(TOKEN, url="http://evil.example")

    def test_ollama_only_local(self):
        with self.assertRaises(SystemExit):
            kw.Ollama("http://192.168.1.5:11434")
        kw.Ollama("http://127.0.0.1:11434")

    def test_chat_streams_and_finishes(self):
        api, ol = FakeApi([{"id": J1, "kind": "chat", "model": "qwen3.5:4b",
                            "input": {"messages": [{"role": "user", "content": "Hi"}], "options": {"temperature": 9, "evil": 1}}}]), FakeOllama(chat_chunks("Hal", "lo"))
        w = kw.Worker(api, ol, progress_every=0)
        w.cfg = {"max_parallel": 1}
        job = api.rpc("nx_ai_worker_claim")
        w.handle(job)
        fin = [c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]
        self.assertTrue(fin["p_ok"])
        self.assertEqual(fin["p_result"]["text"], "Hallo")
        self.assertEqual(ol.seen[0][1]["options"], {"temperature": 2.0})  # begrenzt, Unbekanntes entfernt
        self.assertTrue(any(c[0] == "nx_ai_worker_progress" for c in api.calls))

    def test_rejects_bad_messages(self):
        api = FakeApi()
        w = kw.Worker(api, FakeOllama())
        w.handle({"id": J1, "kind": "chat", "model": "qwen3.5:4b", "input": {"messages": [{"role": "root", "content": "x"}]}})
        fin = [c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]
        self.assertFalse(fin["p_ok"])
        self.assertIn("Ungültige Nachricht", fin["p_error"])

    def test_unknown_kind_and_bad_model(self):
        api = FakeApi()
        w = kw.Worker(api, FakeOllama())
        w.handle({"id": J1, "kind": "shell", "model": "x", "input": {}})
        w.handle({"id": J1, "kind": "chat", "model": "../etc", "input": {}})
        errs = [c[1]["p_error"] for c in api.calls if c[0] == "nx_ai_worker_finish"]
        self.assertIn("Unbekannte Aufgabenart", errs[0])
        self.assertIn("Modellname ungültig", errs[1])

    def test_cancel_stops_stream_without_finish(self):
        api = FakeApi()
        api.cancel_after = 1
        w = kw.Worker(api, FakeOllama(chat_chunks("a", "b", "c")), progress_every=0)
        w.handle({"id": J1, "kind": "chat", "model": "qwen3.5:4b", "input": {"messages": [{"role": "user", "content": "x"}]}})
        self.assertFalse(any(c[0] == "nx_ai_worker_finish" for c in api.calls))

    def test_internal_error_is_not_leaked(self):
        class Boom(FakeOllama):
            def stream(self, path, payload):
                raise ConnectionRefusedError("127.0.0.1:11434 secret detail")
                yield  # pragma: no cover
        api = FakeApi()
        kw.Worker(api, Boom()).handle({"id": J1, "kind": "chat", "model": "m", "input": {"messages": [{"role": "user", "content": "x"}]}})
        fin = [c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]
        self.assertEqual(fin["p_error"], "Fehler auf dem Rechenknoten")

    def test_embed(self):
        api = FakeApi()
        kw.Worker(api, FakeOllama()).handle({"id": J1, "kind": "embed", "model": "nomic-embed-text", "input": {"input": "Hallo"}})
        fin = [c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]
        self.assertEqual(fin["p_result"]["embeddings"], [[0.1, 0.2]])


class VaultTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.key = root / "vault.key"
        self.key.write_bytes(os.urandom(32))
        os.chmod(self.key, 0o600)
        self.vault = kw.Vault(root / "data", self.key)

    def tearDown(self):
        self.tmp.cleanup()

    def entry(self, uid=U1):
        return {"id": J1, "user_id": uid, "kind": "chat", "input": {"messages": [{"role": "user", "content": "geheim"}]},
                "result": {"text": "Antwort"}, "finished_at": "2026-12-13T12:00:00Z"}

    def test_key_permissions(self):
        os.chmod(self.key, 0o644)
        with self.assertRaises(SystemExit):
            kw.Vault(Path(self.tmp.name) / "data", self.key)

    def test_roundtrip_encrypted_and_owner_bound(self):
        ref = self.vault.put(self.entry())
        self.assertEqual(ref, f"v1/{U1}/2026-12/{J1}")
        raw = (Path(self.tmp.name) / "data" / U1 / "2026-12" / f"{J1}.bin").read_bytes()
        self.assertNotIn(b"geheim", raw)
        self.assertEqual(self.vault.get(ref, U1)["result"]["text"], "Antwort")
        with self.assertRaises(kw.TaskError):
            self.vault.get(ref, U2)                       # fremder Eigentümer
        with self.assertRaises(kw.TaskError):
            self.vault.get(f"v1/{U1}/../../etc/{J1}", U1)  # Pfad-Trick

    def test_tamper_detected(self):
        ref = self.vault.put(self.entry())
        p = Path(self.tmp.name) / "data" / U1 / "2026-12" / f"{J1}.bin"
        b = bytearray(p.read_bytes()); b[-1] ^= 1; p.write_bytes(bytes(b))
        with self.assertRaises(kw.TaskError):
            self.vault.get(ref, U1)

    def test_archive_and_restore_via_worker(self):
        api = FakeApi(archive=[self.entry()])
        w = kw.Worker(api, FakeOllama(), self.vault)
        self.assertEqual(w.archive_once(), 1)
        ack = [c for c in api.calls if c[0] == "nx_ai_worker_archive_ack"][0][1]["p_items"]
        w.handle({"id": "22222222-2222-2222-2222-222222222222", "kind": "restore", "user_id": U1, "input": {"archive_ref": ack[0]["ref"]}})
        fin = [c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]
        self.assertTrue(fin["p_ok"])
        self.assertEqual(fin["p_result"]["entry"]["input"]["messages"][0]["content"], "geheim")
        w.handle({"id": "22222222-2222-2222-2222-222222222222", "kind": "restore", "user_id": U2, "input": {"archive_ref": ack[0]["ref"]}})
        self.assertFalse([c for c in api.calls if c[0] == "nx_ai_worker_finish"][-1][1]["p_ok"])


if __name__ == "__main__":
    unittest.main()
