// Ende-zu-Ende über das echte MCP-Protokoll (In-Memory) mit nachgebautem Nexus-RPC.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer, makeRpc } from "../src/server.ts";

const KEY = "nxg_" + "a".repeat(32);
function fakeNexus() {
  const calls: { fn: string; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const fn = String(url).split("/rpc/")[1];
    const body = JSON.parse(String(init.body));
    calls.push({ fn, body });
    if (body.p_key !== KEY) return new Response(JSON.stringify({ message: "Schlüssel ungültig" }), { status: 401 });
    const out: Record<string, unknown> = {
      nx_ai_agent_app: { app: { name: "Creator Suite", status: "online", capabilities: { commands: [{ name: "render" }] } }, logs: [{ at: "2026-12-15T20:00:00Z", message: "ok" }], data: { a: 1 }, scopes: ["read", "command"], key_expires_at: "2027-01-12" },
      nx_ai_agent_command: "cmd-1", nx_ai_agent_note: "note-1", nx_ai_agent_notes: [{ at: "x", from: "claude-code", message: "hi" }],
    };
    return new Response(JSON.stringify(out[fn]), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, calls };
}
async function connect(key = KEY) {
  const nx = fakeNexus();
  const server = buildServer(makeRpc(key, "https://nexus.test", nx.f), "gemini");
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls: nx.calls };
}
const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text);

test("Werkzeuge, Lesen, Befehl, Notizen", async () => {
  const { client, calls } = await connect();
  assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), ["app_command", "app_data", "app_logs", "app_status", "read_notes", "send_note"]);
  const st = JSON.parse(textOf(await client.callTool({ name: "app_status", arguments: {} })));
  assert.equal(st.name, "Creator Suite"); assert.deepEqual(st.commands, ["ping", "render"]);
  assert.deepEqual(JSON.parse(textOf(await client.callTool({ name: "app_data", arguments: {} }))), { a: 1 });
  assert.equal(JSON.parse(textOf(await client.callTool({ name: "app_command", arguments: { action: "render", params: { id: 1 } } }))).queued, "cmd-1");
  await client.callTool({ name: "send_note", arguments: { message: "Hallo Claude Code", to: "claude-code" } });
  const note = calls.find((c) => c.fn === "nx_ai_agent_note")!;
  assert.equal(note.body.p_from, "gemini"); assert.equal(note.body.p_to, "claude-code");
  assert.equal(JSON.parse(textOf(await client.callTool({ name: "read_notes", arguments: { for: "claude-code" } })))[0].message, "hi");
});

test("ohne gültigen Schlüssel: klare Fehlermeldung, keine Anfrage", async () => {
  const { client, calls } = await connect("falsch");
  const r = await client.callTool({ name: "app_status", arguments: {} });
  assert.equal((r as { isError?: boolean }).isError, true);
  assert.match(textOf(r), /nxg_/);
  assert.equal(calls.length, 0);
});
