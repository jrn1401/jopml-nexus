#!/usr/bin/env python3
"""KI-Netz-Worker: Rechenknoten (PC) bzw. Tresor + Dauer-Knoten (Oracle) für JOPML Nexus.

Der Worker verbindet sich nur AUSGEHEND per HTTPS mit Supabase (keine offenen Ports, kein Tailscale nötig),
holt passende KI-Aufgaben ab, rechnet sie mit dem lokalen Ollama und liefert das Ergebnis zurück.
Mit der Art „archive“ (Oracle) holt er außerdem fertige Ergebnisse ab, speichert sie verschlüsselt
(AES-256-GCM, Schlüssel nur auf diesem Rechner) und gibt sie auf Anfrage („restore“) an den Eigentümer zurück.

Start:   python3 agent/ki_worker.py                 (Token: Umgebungsvariable KI_NETZ_TOKEN oder ~/.ki-netz/token)
Prüfen:  python3 agent/ki_worker.py --check         (zeigt Modelle und Konfiguration, holt keine Aufgaben)
Tests:   python3 -m unittest agent/test_ki_worker.py

Sicherheit: keine Shell, keine Befehle von außen. Jede Aufgabe ist reine Daten und läuft über einen festen Handler.
Ollama nur auf 127.0.0.1. Das Token liegt nur lokal (Datei mit Rechten 0600) und wird nie protokolliert.
Nur Python-Standardbibliothek; für den Tresor zusätzlich das Paket „cryptography“.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path



def _load_gaming_guard():
    """Gaming-Modus (Spielen hat Vorrang) aus gaming_guard.py neben dieser Datei – auch mit `python3 -I`.
    Fehlt die Datei, läuft der Worker wie bisher."""
    import importlib.util
    if "gaming_guard" in sys.modules:
        return sys.modules["gaming_guard"].GamingGuard
    f = Path(__file__).resolve().parent / "gaming_guard.py"
    if not f.exists():
        return None
    spec = importlib.util.spec_from_file_location("gaming_guard", f)
    if not spec or not spec.loader:
        return None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["gaming_guard"] = mod  # dataclasses brauchen das Modul in sys.modules (ab Python 3.14 Pflicht)
    spec.loader.exec_module(mod)
    return mod.GamingGuard


GamingGuard = _load_gaming_guard()

VERSION = "1.0.0"
# Öffentliche Werte (wie config.js) – der anon-Schlüssel gibt ohne gültiges Token nichts frei.
SUPABASE_URL = os.environ.get("KI_NETZ_SUPABASE_URL", "https://qeomooxbfpwvcprvmows.supabase.co")
SUPABASE_ANON = os.environ.get("KI_NETZ_SUPABASE_KEY", (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6"
    "ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE"))
HOME = Path(os.environ.get("KI_NETZ_HOME", Path.home() / ".ki-netz"))
TOKEN_RE = re.compile(r"^nxw_[0-9a-f]{48}$")
MODEL_RE = re.compile(r"^[a-z0-9][a-z0-9._:/-]{0,80}$")
UUID_RE = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
ROLES = {"system", "user", "assistant"}
MAX_RESULT_CHARS = 200_000


class TaskError(Exception):
    """Fehler, der als Meldung an den Auftraggeber geht (ohne interne Details)."""


def log(msg: str) -> None:
    print(time.strftime("%Y-%m-%d %H:%M:%S"), msg, flush=True)


# ---------------------------------------------------------------------------------------------------------
# Verbindung zu Supabase (nur RPCs mit Token-Prüfung in der Datenbank)
# ---------------------------------------------------------------------------------------------------------
class Api:
    def __init__(self, token: str, url: str = SUPABASE_URL, key: str = SUPABASE_ANON, timeout: float = 30):
        if not TOKEN_RE.match(token or ""):
            raise SystemExit("Token fehlt oder hat das falsche Format (nxw_…). In Nexus › KI-Netz › Rechenknoten erzeugen.")
        if not url.startswith("https://") and not url.startswith("http://127.0.0.1"):
            raise SystemExit("Supabase-Adresse muss https sein")
        self.token, self.url, self.key, self.timeout = token, url.rstrip("/"), key, timeout

    def rpc(self, fn: str, **params):
        body = json.dumps({"p_token": self.token, **params}).encode()
        req = urllib.request.Request(f"{self.url}/rest/v1/rpc/{fn}", data=body, method="POST", headers={
            "apikey": self.key, "Authorization": f"Bearer {self.key}", "Content-Type": "application/json",
            "User-Agent": f"ki-netz-worker/{VERSION}"})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = json.loads(e.read() or b"{}").get("message", "")
            except Exception:
                pass
            raise RuntimeError(f"{fn}: HTTP {e.code} {detail}".strip()) from None
        return json.loads(raw) if raw.strip() else None


# ---------------------------------------------------------------------------------------------------------
# Ollama (nur lokal)
# ---------------------------------------------------------------------------------------------------------
class Ollama:
    def __init__(self, url: str = "http://127.0.0.1:11434", timeout: float = 600):
        if not re.match(r"^http://(127\.0\.0\.1|localhost)(:\d+)?$", url.rstrip("/")):
            raise SystemExit("OLLAMA_URL muss auf 127.0.0.1 zeigen")
        self.url, self.timeout = url.rstrip("/"), timeout

    def models(self) -> list[str]:
        try:
            with urllib.request.urlopen(f"{self.url}/api/tags", timeout=5) as r:
                tags = json.loads(r.read()).get("models", [])
        except Exception:
            return []
        return sorted({m.get("name", "") for m in tags if MODEL_RE.match(m.get("name", ""))})

    def stream(self, path: str, payload: dict):
        req = urllib.request.Request(f"{self.url}{path}", data=json.dumps(payload).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            for line in r:
                if line.strip():
                    yield json.loads(line)

    def get(self, path: str) -> dict:
        with urllib.request.urlopen(self.url + path, timeout=10) as r:
            return json.loads(r.read() or b"{}")

    def post(self, path: str, payload: dict) -> dict:
        req = urllib.request.Request(f"{self.url}{path}", data=json.dumps(payload).encode(), method="POST",
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=self.timeout) as r:
            return json.loads(r.read())


def clean_options(o) -> dict:
    """Nur bekannte, begrenzte Optionen an Ollama weitergeben."""
    if not isinstance(o, dict):
        return {}
    out = {}
    limits = {"temperature": (0.0, 2.0), "top_p": (0.0, 1.0), "num_ctx": (256, 32768), "num_predict": (1, 8192), "seed": (0, 2**31)}
    for k, (lo, hi) in limits.items():
        v = o.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            out[k] = min(max(v, lo), hi)
    return out


def check_messages(msgs) -> list[dict]:
    if not isinstance(msgs, list) or not 1 <= len(msgs) <= 200:
        raise TaskError("messages muss eine Liste mit 1–200 Einträgen sein")
    out = []
    for m in msgs:
        if not isinstance(m, dict) or m.get("role") not in ROLES or not isinstance(m.get("content"), str):
            raise TaskError("Ungültige Nachricht (role/content)")
        out.append({"role": m["role"], "content": m["content"]})
    return out


# ---------------------------------------------------------------------------------------------------------
# Tresor (Oracle): AES-256-GCM pro Eintrag, AAD = Aufgabe + Eigentümer
# ---------------------------------------------------------------------------------------------------------
class Vault:
    def __init__(self, root: Path, key_file: Path):
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM  # nur im Tresor-Betrieb nötig
        key = key_file.read_bytes()
        if len(key) != 32:
            raise SystemExit("Tresor-Schlüssel muss 32 Byte haben (siehe tools/oracle/setup.sh)")
        if os.name == "posix" and key_file.stat().st_mode & 0o077:
            raise SystemExit(f"{key_file} ist für andere lesbar – bitte chmod 600")
        self.aead, self.root = AESGCM(key), root
        root.mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _aad(job_id: str, user_id: str) -> bytes:
        return f"ki-netz:v1:{job_id}:{user_id}".encode()

    @staticmethod
    def _parse(ref: str):
        m = re.match(r"^v1/([0-9a-f-]{36})/(\d{4}-\d{2})/([0-9a-f-]{36})$", ref or "")
        if not m or not UUID_RE.match(m.group(1)) or not UUID_RE.match(m.group(3)):
            raise TaskError("Archiv-Verweis ungültig")
        return m.group(1), m.group(2), m.group(3)

    def _path(self, ref: str) -> Path:
        owner, month, job = self._parse(ref)
        return self.root / owner / month / f"{job}.bin"

    def put(self, entry: dict) -> str:
        job_id, user_id = entry["id"], entry["user_id"]
        if not UUID_RE.match(job_id) or not UUID_RE.match(user_id):
            raise ValueError("ungültige ID")
        month = (entry.get("finished_at") or entry.get("created_at") or time.strftime("%Y-%m"))[:7]
        ref = f"v1/{user_id}/{month}/{job_id}"
        path = self._path(ref)
        path.parent.mkdir(parents=True, exist_ok=True)
        nonce = os.urandom(12)
        blob = nonce + self.aead.encrypt(nonce, json.dumps(entry, ensure_ascii=False).encode(), self._aad(job_id, user_id))
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(blob)
        os.replace(tmp, path)
        return ref

    def get(self, ref: str, user_id: str) -> dict:
        owner, _, _ = self._parse(ref)
        if owner != user_id:
            raise TaskError("Kein Zugriff auf diesen Eintrag")
        path = self._path(ref)
        if not path.exists():
            raise TaskError("Eintrag nicht im Tresor")
        blob = path.read_bytes()
        job_id = path.stem
        try:
            data = self.aead.decrypt(blob[:12], blob[12:], self._aad(job_id, user_id))
        except Exception:
            raise TaskError("Eintrag beschädigt oder gehört jemand anderem") from None
        return json.loads(data)


# ---------------------------------------------------------------------------------------------------------
# Worker
# ---------------------------------------------------------------------------------------------------------
class Worker:
    def __init__(self, api: Api, ollama: Ollama, vault: Vault | None = None, progress_every: float = 1.5):
        self.api, self.ollama, self.vault, self.progress_every = api, ollama, vault, progress_every
        self.cfg: dict = {}
        self.running: set[str] = set()
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.guard = GamingGuard(HOME) if GamingGuard else None

    # --- Lebenszeichen ---
    def hello(self) -> dict:
        info = {"version": VERSION, "platform": sys.platform, "host": os.uname().nodename if hasattr(os, "uname") else "",
                "vault": self.vault is not None}
        if self.guard:
            info["gaming"] = self.guard.last.busy
            info["paused_reason"] = self.guard.last.reason
        self.cfg = self.api.rpc("nx_ai_worker_hello", p_models=self.ollama.models(), p_info=info) or {}
        return self.cfg

    # --- Handler: fest, ohne Shell ---
    def run_job(self, job: dict) -> dict:
        kind, model, inp = job.get("kind"), job.get("model"), job.get("input") or {}
        if kind == "restore":
            if not self.vault:
                raise TaskError("Dieser Knoten hat keinen Tresor")
            return {"entry": self.vault.get(str(inp.get("archive_ref", "")), str(job.get("user_id", "")))}
        if not isinstance(model, str) or not MODEL_RE.match(model):
            raise TaskError("Modellname ungültig")
        opts = clean_options(inp.get("options"))
        if kind == "chat":
            payload = {"model": model, "messages": check_messages(inp.get("messages")), "stream": True, "options": opts}
            if isinstance(inp.get("think"), bool):
                payload["think"] = inp["think"]
            return self._stream(job["id"], "/api/chat", payload, lambda c: (c.get("message") or {}).get("content", ""))
        if kind == "generate":
            prompt = inp.get("prompt")
            if not isinstance(prompt, str) or not prompt.strip():
                raise TaskError("prompt fehlt")
            payload = {"model": model, "prompt": prompt, "stream": True, "options": opts}
            if isinstance(inp.get("system"), str):
                payload["system"] = inp["system"][:20000]
            return self._stream(job["id"], "/api/generate", payload, lambda c: c.get("response", ""))
        if kind == "embed":
            text = inp.get("input")
            if not (isinstance(text, str) or (isinstance(text, list) and all(isinstance(t, str) for t in text) and len(text) <= 64)):
                raise TaskError("input muss Text oder Liste von Texten sein")
            r = self.ollama.post("/api/embed", {"model": model, "input": text})
            return {"embeddings": r.get("embeddings", [])}
        raise TaskError(f"Unbekannte Aufgabenart {kind!r}")

    def _stream(self, job_id: str, path: str, payload: dict, pick) -> dict:
        text, last, stats = [], 0.0, {}
        for chunk in self.ollama.stream(path, payload):
            text.append(pick(chunk) or "")
            if sum(map(len, text)) > MAX_RESULT_CHARS:
                raise TaskError("Antwort zu lang")
            if chunk.get("done"):
                stats = {k: chunk.get(k) for k in ("total_duration", "eval_count", "prompt_eval_count") if k in chunk}
                break
            if time.monotonic() - last > self.progress_every:
                last = time.monotonic()
                if self.api.rpc("nx_ai_worker_progress", p_job=job_id, p_partial="".join(text)) is False:
                    raise TaskError("abgebrochen")
        return {"text": "".join(text), "stats": stats}

    def handle(self, job: dict) -> None:
        jid = job["id"]
        try:
            result = self.run_job(job)
            self.api.rpc("nx_ai_worker_finish", p_job=jid, p_ok=True, p_result=result, p_error=None)
            log(f"Aufgabe {jid[:8]} ({job.get('kind')}, {job.get('model') or '-'}) fertig")
        except TaskError as e:
            if str(e) != "abgebrochen":
                self._fail(jid, str(e))
            log(f"Aufgabe {jid[:8]}: {e}")
        except Exception as e:  # interner Fehler: knappe Meldung an den Auftraggeber
            self._fail(jid, "Fehler auf dem Rechenknoten")
            log(f"Aufgabe {jid[:8]} Fehler: {type(e).__name__}: {e}")
        finally:
            with self.lock:
                self.running.discard(jid)

    def _fail(self, jid: str, msg: str) -> None:
        try:
            self.api.rpc("nx_ai_worker_finish", p_job=jid, p_ok=False, p_result=None, p_error=msg[:500])
        except Exception as e:
            log(f"Fehlermeldung für {jid[:8]} nicht zugestellt: {e}")

    # --- Tresor ---
    def archive_once(self) -> int:
        if not self.vault:
            return 0
        items = self.api.rpc("nx_ai_worker_archive_pull", p_limit=20) or []
        acks = []
        for e in items:
            try:
                acks.append({"id": e["id"], "ref": self.vault.put(e)})
            except Exception as err:
                log(f"Archiv {str(e.get('id'))[:8]} fehlgeschlagen: {err}")
        if acks:
            self.api.rpc("nx_ai_worker_archive_ack", p_items=acks)
            log(f"{len(acks)} Ergebnis(se) verschlüsselt im Tresor abgelegt")
        return len(acks)

    # --- Schleife ---
    def unload_models(self) -> None:
        """Gibt den Grafikspeicher frei (Ollama keep_alive 0), z. B. wenn ein Spiel startet."""
        try:
            for m in (self.ollama.get("/api/ps").get("models") or []):
                name = m.get("name") or m.get("model")
                if isinstance(name, str) and MODEL_RE.match(name):
                    self.ollama.post("/api/generate", {"model": name, "keep_alive": 0})
                    log(f"Modell {name} entladen (Spiel läuft)")
        except Exception as e:
            log(f"Modelle nicht entladen: {e}")

    def guard_allows(self) -> bool:
        """Gaming-Modus/Ressourcen: False = gerade keine neuen Aufgaben (laufende werden fertig gerechnet)."""
        if not self.guard:
            return True
        with self.lock:
            own = len(self.running)
        st = self.guard.check(own_jobs=own)
        if self.guard.changed:
            log(f"Pausiert: {st.reason}" if st.busy else "Wieder bereit für Aufgaben")
            if self.guard.became_game and self.guard.limits().get("unload_on_game", True):
                self.unload_models()
        return not st.busy

    def claim_once(self) -> bool:
        with self.lock:
            if len(self.running) >= int(self.cfg.get("max_parallel", 1)):
                return False
        if not self.guard_allows():
            return False
        job = self.api.rpc("nx_ai_worker_claim")
        if not job:
            return False
        with self.lock:
            self.running.add(job["id"])
        threading.Thread(target=self.handle, args=(job,), daemon=True).start()
        return True

    def loop(self) -> None:
        last_hello = last_archive = 0.0
        backoff = 0
        while not self.stop.is_set():
            try:
                if not self.cfg or time.monotonic() - last_hello > 60:
                    first = not self.cfg
                    self.hello(); last_hello = time.monotonic()
                    if first:
                        log(f"Verbunden als „{self.cfg.get('name')}“ ({self.cfg.get('role')}), Arten {self.cfg.get('kinds')}")
                if self.vault and time.monotonic() - last_archive > 30:
                    self.archive_once(); last_archive = time.monotonic()
                got = self.claim_once()
                backoff = 0
                wait = self.cfg.get("poll_busy_s", 2) if (got or self.running) else self.cfg.get("poll_idle_s", 10)
            except Exception as e:
                backoff = min(backoff + 1, 6)
                wait = 5 * 2 ** backoff
                log(f"Verbindung gestört ({e}) – neuer Versuch in {wait} s")
            self.stop.wait(wait)


def read_token() -> str:
    t = os.environ.get("KI_NETZ_TOKEN", "").strip()
    f = HOME / "token"
    if not t and f.exists():
        if os.name == "posix" and f.stat().st_mode & 0o077:
            raise SystemExit(f"{f} ist für andere lesbar – bitte chmod 600")
        t = f.read_text().strip()
    return t


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description="KI-Netz-Worker für JOPML Nexus")
    ap.add_argument("--check", action="store_true", help="Konfiguration und Modelle anzeigen, nichts abholen")
    ap.add_argument("--vault", help="Tresor-Ordner (nur Oracle), z. B. /srv/tresor/data")
    ap.add_argument("--vault-key", help="Tresor-Schlüsseldatei (32 Byte, chmod 600)")
    a = ap.parse_args(argv)
    ollama = Ollama(os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434"))
    vault = Vault(Path(a.vault), Path(a.vault_key)) if a.vault else None
    api = Api(read_token())
    w = Worker(api, ollama, vault)
    if a.check:
        print(json.dumps({"models": ollama.models(), "config": w.hello(), "vault": bool(vault)}, indent=2, ensure_ascii=False))
        return
    try:
        w.loop()
    except KeyboardInterrupt:
        w.stop.set()


if __name__ == "__main__":
    main()
