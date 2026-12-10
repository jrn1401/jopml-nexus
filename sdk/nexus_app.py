"""JOPML Nexus – App-SDK (Python 3.8+, ohne Abhängigkeiten).

Verbindet eine App mit der App-Zentrale in Nexus: anmelden + kalibrieren, Heartbeat, Logs, Daten, Befehle.

    import os
    from nexus_app import NexusApp

    nexus = NexusApp(
        key=os.environ["NEXUS_APP_KEY"],          # Verbindungsschlüssel nxk_… (NIE ins Repo schreiben)
        version="1.0.0", platform="windows",
        metrics=lambda: {"queue": len(jobs)},
        processes=lambda: [{"name": "worker", "status": "läuft"}],
        key_file=".nexus-key",                    # optional: erlaubt die automatische Schlüssel-Rotation
    )

    @nexus.command("cache.clear", description="Cache leeren")
    def clear_cache(params):
        cache.clear()
        return {"ok": True}

    nexus.start()                                 # läuft in einem Hintergrund-Thread
    nexus.log("info", "Gestartet")
    nexus.set("config", {"mode": "prod"})
"""
import json
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

NEXUS_APPS_URL = "https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps"


class NexusError(Exception):
    def __init__(self, msg, status=0, code=None):
        super().__init__(msg)
        self.status, self.code = status, code


class NexusApp:
    def __init__(self, key=None, url=NEXUS_APPS_URL, version=None, platform=None, host=None,
                 metrics=None, processes=None, metric_defs=None, data_defs=None,
                 poll_seconds=30, key_file=None, on_error=None):
        if key_file and os.path.exists(key_file):
            key = open(key_file, encoding="utf-8").read().strip() or key
        if not key or not key.startswith("nxk_") or len(key) != 52:
            raise ValueError("NexusApp: gültiger Verbindungsschlüssel (nxk_…) fehlt")
        self.key, self.url, self.key_file = key, url, key_file
        self.version, self.platform, self.host = version, platform, host
        self.metrics_fn, self.processes_fn = metrics, processes
        self.metric_defs, self.data_defs = metric_defs or [], data_defs or []
        self.poll, self.token, self.on_error = poll_seconds, None, on_error
        self.commands = {}
        self.status, self.status_text = "online", None
        self._buf, self._lock, self._stop = [], threading.Lock(), threading.Event()
        self._fails = 0

    # ---------- Befehle registrieren ----------
    def command(self, name, description=None, params=None, danger=False):
        def deco(fn):
            self.commands[name] = {"fn": fn, "description": description, "params": params or {}, "danger": danger}
            return fn
        return deco

    def manifest(self):
        return {
            "version": self.version, "platform": self.platform, "host": self.host, "poll_seconds": self.poll,
            "commands": [{"name": n, "description": c["description"], "params": c["params"], "danger": c["danger"]} for n, c in self.commands.items()],
            "metrics": self.metric_defs, "data": self.data_defs,
        }

    # ---------- HTTP ----------
    def _req(self, path, body=None, auth=None, method="POST"):
        data = None if method == "GET" else json.dumps(body or {}, default=str).encode()
        req = urllib.request.Request(self.url + path, data=data, method=method, headers={
            "Content-Type": "application/json", "Authorization": "Bearer " + (auth or self.token or ""), "User-Agent": "nexus-app-py"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            try:
                d = json.loads(e.read() or b"{}")
            except Exception:
                d = {}
            raise NexusError(d.get("error") or f"HTTP {e.code}", e.code, d.get("code"))

    def connect(self):
        d = self._req("/connect", {"manifest": self.manifest(), "can_store_key": bool(self.key_file)}, auth=self.key)
        self.token, self.poll, self.app_id = d["token"], d.get("poll_seconds", self.poll), d.get("app_id")
        if d.get("next_key") and self.key_file:
            with open(self.key_file, "w", encoding="utf-8") as f:
                f.write(d["next_key"])
            self.key = d["next_key"]
        return d

    # ---------- Ablauf ----------
    def start(self):
        self.connect()
        threading.Thread(target=self._loop, daemon=True, name="nexus-app").start()
        return self

    def _loop(self):
        time.sleep(1)
        while not self._stop.is_set():
            self._beat()
            self.flush()
            wait = min(300, self.poll * (min(2 ** self._fails, 10) if self._fails else 1))
            self._stop.wait(wait)

    def _beat(self):
        try:
            body = {"status": self.status, "status_text": self.status_text, "version": self.version}
            if self.metrics_fn:
                body["metrics"] = self.metrics_fn()
            if self.processes_fn:
                body["processes"] = self.processes_fn()
            d = self._req("/heartbeat", body)
            self._fails = 0
            if d.get("token"):
                self.token = d["token"]
            self.poll = d.get("poll_seconds", self.poll)
            for c in d.get("commands", []):
                self._run(c)
        except NexusError as e:
            if e.status == 401:
                try:
                    self.connect()
                    self._fails = 0
                    return
                except Exception:
                    pass
            self._fails += 1
            self.on_error and self.on_error(e)
        except Exception as e:  # Netzwerk
            self._fails += 1
            self.on_error and self.on_error(e)

    def _run(self, c):
        status, message, result = "ok", None, None
        if c["action"] == "ping":
            result = {"pong": True}
        elif c["action"] not in self.commands:
            status, message = "abgelehnt", "Unbekannter Befehl"
        else:
            h = self.commands[c["action"]]
            try:
                for p, d in h["params"].items():
                    if d.get("required") and c.get("params", {}).get(p) in (None, ""):
                        raise ValueError(f"Parameter „{p}“ fehlt")
                result = h["fn"](c.get("params") or {})
            except Exception as e:
                status, message = "fehler", str(e)[:500]
        try:
            self._req(f"/commands/{c['id']}/result", {"status": status, "message": message, "result": result})
        except Exception as e:
            self.on_error and self.on_error(e)

    # ---------- Logs, Daten, Status ----------
    def log(self, level, message, data=None, source=None):
        with self._lock:
            self._buf.append({"level": level, "message": str(message)[:2000], "data": data, "source": source,
                              "at": datetime.now(timezone.utc).isoformat()})
        if level == "error" or len(self._buf) >= 100:
            self.flush()

    def flush(self):
        with self._lock:
            logs, self._buf = self._buf[:100], self._buf[100:]
        if logs and self.token:
            try:
                self._req("/logs", {"logs": logs})
            except Exception as e:
                self.on_error and self.on_error(e)

    def set(self, key, value):
        return self._req("/data", {"data": {key: value}})

    def set_many(self, obj):
        return self._req("/data", {"data": obj})

    def set_status(self, status, text=None):
        """status: online | warnung | fehler"""
        self.status, self.status_text = status, text

    def stop(self):
        self._stop.set()
        self.flush()
        try:
            self._req("/disconnect", {})
        except Exception:
            pass
