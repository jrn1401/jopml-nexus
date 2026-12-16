#!/usr/bin/env python3
"""Agenten-Werkzeug für Claude Code (und Menschen): eine App der Nexus-App-Zentrale lesen und steuern.

Schlüssel: Umgebungsvariable NEXUS_AGENT_KEY (nxg_…, in Nexus › KI-Netz › Agenten-Schlüssel erzeugt). Nie ins Repo.
  python3 tools/ki-netz/nexus_agent.py status            # Status, Version, Kennzahlen, Manifest-Befehle
  python3 tools/ki-netz/nexus_agent.py logs [anzahl]     # letzte Logs
  python3 tools/ki-netz/nexus_agent.py data              # gespeicherte Daten der App
  python3 tools/ki-netz/nexus_agent.py command <befehl> ['{"json":"parameter"}']   # nur Befehle aus dem Manifest
  python3 tools/ki-netz/nexus_agent.py note "Text" [--to claude-chat] [--ref "PR #12"]  # Nachricht an die andere Claude-Sitzung
  python3 tools/ki-netz/nexus_agent.py notes [--since 2026-12-13T12:00] [--for claude-code]  # Nachrichten lesen
  python3 tools/ki-netz/nexus_agent.py watch [--for claude-code]   # neue Nachrichten alle 30 s anzeigen (Strg+C beendet)
Übergabe (gemeinsames Arbeitsprotokoll, wenn eine KI am Limit ist – jede andere KI macht dort weiter):
  python3 tools/ki-netz/nexus_agent.py handoff put --project "Creator Suite" --task "…" --done "…" --next "…" \
          [--files "a.ts,b.ts"] [--repo jrn1401/creator-suite] [--branch claude/x] [--reason "Claude-Limit"] [--id <id>]
  python3 tools/ki-netz/nexus_agent.py handoff list [--status offen|übernommen|erledigt|alle]
  python3 tools/ki-netz/nexus_agent.py handoff take <id>      # übernehmen und Weiter-Prompt ausgeben
  python3 tools/ki-netz/nexus_agent.py handoff done <id> ["was zuletzt erledigt wurde"]
Absender: Umgebungsvariable NEXUS_AGENT_FROM (Standard: claude-code).
Der Schlüssel kann nichts löschen, keine Schlüssel erzeugen und keine Shell-Befehle ausführen.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

URL = os.environ.get("NEXUS_URL", "https://qeomooxbfpwvcprvmows.supabase.co")
ANON = os.environ.get("NEXUS_PUBLIC_KEY", (
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6"
    "ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE"))


def rpc(fn, **p):
    key = os.environ.get("NEXUS_AGENT_KEY", "").strip()
    if not key.startswith("nxg_"):
        sys.exit("NEXUS_AGENT_KEY fehlt (nxg_…). In Nexus › KI-Netz › Agenten-Schlüssel erzeugen.")
    req = urllib.request.Request(f"{URL}/rest/v1/rpc/{fn}", data=json.dumps({"p_key": key, **p}).encode(), method="POST",
                                 headers={"apikey": ANON, "Authorization": f"Bearer {ANON}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        sys.exit(f"Fehler {e.code}: {json.loads(e.read() or b'{}').get('message', '')}")


def opts(a):
    """Trennt Text-Argumente von --schalter wert."""
    rest, o, i = [], {}, 0
    while i < len(a):
        if a[i].startswith("--") and i + 1 < len(a):
            o[a[i][2:]] = a[i + 1]; i += 2
        else:
            rest.append(a[i]); i += 1
    return rest, o


def show(notes):
    for n in notes:
        to = f" → {n['to']}" if n.get("to") else ""
        ref = f" [{n['ref']}]" if n.get("ref") else ""
        print(f"{n['at'][:19]} {n.get('from') or '?'}{to}{ref}: {n['message']}")


HANDOFF_FIELDS = ("project", "task", "done", "next", "repo", "branch", "reason")


def handoff_prompt(h):
    """Weiter-Prompt für die nächste KI: genau dort weitermachen, wo die letzte aufgehört hat."""
    lines = [f"Übernimm diese Aufgabe aus dem Nexus-Arbeitsprotokoll (Übergabe {h['id']}).",
             f"Projekt: {h['project']}", f"Aufgabe: {h['task']}"]
    if h.get("repo"):
        lines.append(f"Repository: {h['repo']}" + (f", Branch {h['branch']}" if h.get("branch") else ""))
    if h.get("done"):
        lines.append(f"Bisher erledigt: {h['done']}")
    if h.get("next"):
        lines.append(f"Nächster Schritt: {h['next']}")
    if h.get("files"):
        lines.append("Betroffene Dateien: " + ", ".join(h["files"]))
    lines.append("Lies zuerst den Stand im Repository, mach beim nächsten Schritt weiter und trag am Ende den neuen Stand "
                 "als Übergabe ein (nexus_agent.py handoff put --id … oder handoff done …).")
    return "\n".join(lines)


def show_handoffs(items):
    for h in items:
        who = f" · {h['from_agent']}" + (f" → {h['taken_by']}" if h.get("taken_by") else "")
        print(f"{h['id']}  [{h['status']}] {h['created_at'][:16]}{who}  {h['project']}: {h['task']}")
        if h.get("next"):
            print(f"    nächster Schritt: {h['next']}")


def handoff(a):
    sender = os.environ.get("NEXUS_AGENT_FROM", "claude-code")
    cmd = a[0] if a else "list"
    rest, o = opts(a[1:])
    if cmd == "put":
        p = {k: o[k] for k in HANDOFF_FIELDS if k in o}
        if "files" in o:
            p["files"] = [f.strip() for f in o["files"].split(",") if f.strip()]
        if not o.get("id") and not (p.get("project") and p.get("task")):
            sys.exit("handoff put braucht --project und --task (oder --id zum Fortschreiben).")
        print("Übergabe gespeichert:", rpc("nx_ai_agent_handoff_save", p=p, p_id=o.get("id"), p_from=sender))
    elif cmd == "list":
        st = o.get("status", "offen")
        show_handoffs(rpc("nx_ai_agent_handoffs", p_status=None if st == "alle" else st, p_limit=int(o.get("limit", 20))))
    elif cmd == "take" and rest:
        rpc("nx_ai_agent_handoff_save", p={"status": "übernommen"}, p_id=rest[0], p_from=sender)
        h = next((x for x in rpc("nx_ai_agent_handoffs", p_status="übernommen", p_limit=100) if x["id"] == rest[0]), None)
        print(handoff_prompt(h) if h else "Übernommen.")
    elif cmd == "done" and rest:
        p = {"status": "erledigt"}
        if len(rest) > 1:
            p["done"] = " ".join(rest[1:])
        print("Erledigt:", rpc("nx_ai_agent_handoff_save", p=p, p_id=rest[0], p_from=sender))
    else:
        sys.exit(__doc__)


def main(a):
    if not a or a[0] in ("-h", "--help"):
        print(__doc__); return
    if a[0] == "status":
        d = rpc("nx_ai_agent_app", p_logs=1)
        app = d["app"]
        print(json.dumps({k: app.get(k) for k in ("name", "status", "status_text", "version", "host", "last_seen", "metrics")}, indent=2, ensure_ascii=False))
        print("Befehle:", ", ".join(["ping"] + [c.get("name") for c in (app.get("capabilities") or {}).get("commands", [])]))
        print("Schlüssel gültig bis", d["key_expires_at"], "· Rechte", ", ".join(d["scopes"]))
    elif a[0] == "logs":
        for l in reversed(rpc("nx_ai_agent_app", p_logs=int(a[1]) if len(a) > 1 else 50)["logs"]):
            print(l["at"][:19], l["level"].upper().ljust(5), l.get("source") or "", l["message"])
    elif a[0] == "data":
        print(json.dumps(rpc("nx_ai_agent_app", p_logs=1)["data"], indent=2, ensure_ascii=False))
    elif a[0] == "command" and len(a) >= 2:
        params = json.loads(a[2]) if len(a) > 2 else {}
        print("Befehl eingereiht:", rpc("nx_ai_agent_command", p_action=a[1], p_params=params))
    elif a[0] == "note" and len(a) >= 2:
        rest, o = opts(a[1:])
        nid = rpc("nx_ai_agent_note", p_message=" ".join(rest), p_from=os.environ.get("NEXUS_AGENT_FROM", "claude-code"),
                  p_to=o.get("to"), p_ref=o.get("ref"))
        print("Notiz gesendet:", nid)
    elif a[0] == "handoff":
        handoff(a[1:])
    elif a[0] in ("notes", "watch"):
        _, o = opts(a[1:])
        since = o.get("since")
        while True:
            notes = rpc("nx_ai_agent_notes", p_since=since, p_for=o.get("for"), p_limit=int(o.get("limit", 50)))
            show(notes)
            if a[0] == "notes":
                return
            if notes:
                since = notes[-1]["at"]
            time.sleep(30)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
