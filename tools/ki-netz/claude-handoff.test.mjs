// Tests für die automatische Nexus-Übergabe aus Claude Code (ohne Netz).
// Start: node --test tools/ki-netz/
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "cc-handoff-"));
process.env.CLAUDE_CONFIG_DIR = home;
const KEY = "nxg_" + "0".repeat(48);
process.env.NEXUS_AGENT_KEY = KEY;
const m = await import("./claude-handoff.mjs");

test("parseRemote erkennt GitHub-URLs", () => {
  assert.equal(m.parseRemote("https://github.com/jrn1401/creator-suite.git"), "jrn1401/creator-suite");
  assert.equal(m.parseRemote("git@github.com:jrn1401/jopml-nexus.git"), "jrn1401/jopml-nexus");
  assert.equal(m.parseRemote("https://gitlab.com/a/b"), null);
  assert.equal(m.parseRemote(null), null);
});

test("readTranscript: letzter Prompt, letzte Antwort, Limit", () => {
  const f = path.join(home, "t.jsonl");
  const lines = [
    { type: "user", message: { role: "user", content: "Baue den Export-Knopf" } },
    { type: "user", message: { role: "user", content: "<command-name>/x</command-name>" } },
    { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "Export fertig, Tests fehlen noch." }] } },
  ];
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join("\n") + "\nkaputt\n");
  let tr = m.readTranscript(f);
  assert.equal(tr.prompt, "Baue den Export-Knopf");
  assert.equal(tr.answer, "Export fertig, Tests fehlen noch.");
  assert.equal(tr.limit, false);
  fs.appendFileSync(f, JSON.stringify({ type: "assistant", isApiErrorMessage: true, message: { role: "assistant", content: [{ type: "text", text: "Claude usage limit reached. Resets 5pm" }] } }) + "\n");
  tr = m.readTranscript(f);
  assert.equal(tr.limit, true);
  assert.deepEqual(m.readTranscript(path.join(home, "fehlt.jsonl")), { prompt: null, answer: null, limit: false });
});

test("ratePct nimmt den höchsten frischen Wert", () => {
  fs.mkdirSync(path.join(home, "nexus-handoff"), { recursive: true });
  const now = Date.now();
  fs.writeFileSync(path.join(home, "nexus-handoff", "rate.json"), JSON.stringify({
    five_hour: { pct: 93, resets_at: now / 1000 + 600 },
    seven_day: { pct: 40, resets_at: now / 1000 + 9999 },
  }));
  assert.equal(m.ratePct(null, now), 93);
  // abgelaufenes Fenster zählt nicht mehr
  assert.equal(m.ratePct(null, now + 3_600_000), 40);
  fs.rmSync(path.join(home, "nexus-handoff", "rate.json"));
  assert.equal(m.ratePct(null, now), 0);
});

test("buildHandoff: Inhalt, ohne Text auf Wunsch", () => {
  const info = { project: "creator-suite", branch: "claude/x", repo: "jrn1401/creator-suite", files: ["a.ts"], commits: ["abc feat: y"] };
  const p = m.buildHandoff(info, { prompt: "Mach Z", answer: "Z halb fertig" }, { reason: "Claude-Limit (95 %)" });
  assert.equal(p.task, "Mach Z");
  assert.match(p.done, /abc feat: y/);
  assert.equal(p.next, "Z halb fertig");
  assert.equal(p.repo, "jrn1401/creator-suite");
  assert.equal(p.reason, "Claude-Limit (95 %)");
  const q = m.buildHandoff({ ...info, repo: null, commits: [] }, { prompt: "geheim", answer: "geheim" }, { sendText: false });
  assert.equal(q.task, "Arbeit an claude/x");
  assert.ok(!("repo" in q));
  assert.ok(!JSON.stringify(q).includes("geheim"));
});

test("addHooks/removeHooks sind idempotent und lassen Fremdes stehen", () => {
  const cmd = 'node "/x/claude-handoff.mjs" hook';
  const st = { hooks: { Stop: [{ hooks: [{ type: "command", command: "andere.sh" }] }] }, statusLine: undefined };
  m.addHooks(st, cmd, { statusline: true });
  m.addHooks(st, cmd, { statusline: true });
  assert.equal(st.hooks.Stop.length, 2);
  assert.equal(st.hooks.PreCompact.length, 1);
  assert.equal(st.statusLine.command, 'node "/x/claude-handoff.mjs" statusline');
  m.removeHooks(st, "claude-handoff.mjs");
  assert.deepEqual(st.hooks, { Stop: [{ hooks: [{ type: "command", command: "andere.sh" }] }] });
  assert.equal(st.statusLine, undefined);
  // vorhandene Statuszeile wird nicht überschrieben
  const st2 = m.addHooks({ statusLine: { type: "command", command: "meins" } }, cmd, { statusline: true });
  assert.equal(st2.statusLine.command, "meins");
});

test("writeHandoff: schreibt, drosselt, meldet Limit einmal", async () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "cc-repo-"));
  const g = (...a) => execFileSync("git", a, { cwd: repo, stdio: "ignore" });
  g("init", "-q", "-b", "claude/test");
  g("config", "user.email", "t@example.invalid");
  g("config", "user.name", "Test");
  g("remote", "add", "origin", "https://github.com/jrn1401/demo.git");
  fs.writeFileSync(path.join(repo, "a.txt"), "1");
  fs.writeFileSync(path.join(repo, ".env"), "GEHEIM=1");
  g("add", "a.txt");
  g("commit", "-qm", "feat: a");
  fs.writeFileSync(path.join(repo, "b.txt"), "2");

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, opt) => {
    calls.push({ url: String(url), body: JSON.parse(opt.body) });
    return new Response(JSON.stringify("11111111-1111-4111-8111-111111111111"), { status: 200 });
  };
  try {
    const r1 = await m.writeHandoff({ cwd: repo, event: "Stop" });
    assert.equal(r1.id, "11111111-1111-4111-8111-111111111111");
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /rpc\/nx_ai_agent_handoff_save$/);
    const b = calls[0].body;
    assert.equal(b.p_key, KEY);
    assert.equal(b.p.repo, "jrn1401/demo");
    assert.equal(b.p.branch, "claude/test");
    assert.deepEqual(b.p.files, ["b.txt"]); // .env wird nie gemeldet
    assert.equal(b.p_id, null);

    const r2 = await m.writeHandoff({ cwd: repo, event: "Stop" });
    assert.equal(r2.skipped, "gedrosselt");

    // Limit erreicht → sofort Update derselben Übergabe, danach gedrosselt
    fs.writeFileSync(path.join(home, "nexus-handoff", "rate.json"), JSON.stringify({ five_hour: { pct: 96 } }));
    const r3 = await m.writeHandoff({ cwd: repo, event: "Statuszeile" });
    assert.equal(r3.limit, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].body.p_id, "11111111-1111-4111-8111-111111111111");
    assert.match(calls[1].body.p.reason, /Claude-Limit \(96 %\)/);
    assert.ok(!("task" in calls[1].body.p));
    const r4 = await m.writeHandoff({ cwd: repo, event: "Statuszeile" });
    assert.equal(r4.skipped, "gedrosselt");

    const r5 = await m.writeHandoff({ cwd: os.tmpdir(), event: "Stop" });
    assert.equal(r5.skipped, "kein Git-Repository");
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(path.join(home, "nexus-handoff", "rate.json"), { force: true });
  }
});

test("hook-Befehl blockiert nie (Exit 0 auch ohne Netz/Schlüssel)", () => {
  const script = new URL("./claude-handoff.mjs", import.meta.url).pathname;
  const out = execFileSync(process.execPath, [script, "hook"], {
    input: JSON.stringify({ cwd: os.tmpdir(), hook_event_name: "Stop" }),
    env: { ...process.env, NEXUS_AGENT_KEY: "" , CLAUDE_CONFIG_DIR: home },
    encoding: "utf8",
  });
  assert.equal(out, "");
});
