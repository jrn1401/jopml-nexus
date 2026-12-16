// Tests für nx-mcp ohne Netz: die Datenbank wird durch eine Attrappe ersetzt.
// Aufruf: deno test --allow-env --allow-read --allow-net=registry.npmjs.org supabase/functions/nx-mcp/index.test.ts
import { assert, assertEquals } from "jsr:@std/assert@1";
Deno.env.set("SUPABASE_URL", "http://localhost:1");
Deno.env.set("SUPABASE_ANON_KEY", "test");
const { serve, tokenFrom } = await import("./index.ts");

const TOK = "nxm_" + "a".repeat(48);
const calls: Array<[string, unknown]> = [];
const fake = (t: string) => async (tool: string, args: unknown) => {
  calls.push([tool, args]);
  if (t !== TOK) throw new Error("KI-Link ungültig oder widerrufen");
  if (tool === "tools") return [{ name: "whoami", description: "d", inputSchema: { type: "object" }, w: false }, { name: "add_task", description: "d", inputSchema: { type: "object" }, w: true }];
  if (tool === "add_task" && !(args as { title?: string }).title) throw new Error("Feld „title“ fehlt");
  return tool === "list_tasks" ? [{ id: "1", title: "A" }] : { ok: true };
};
const post = (body: unknown, path = `/nx-mcp/${TOK}`, headers: Record<string, string> = {}) =>
  serve(new Request(`http://x/functions/v1${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), fake);

Deno.test("Token aus Pfad oder Bearer", () => {
  assertEquals(tokenFrom(new Request(`http://x/nx-mcp/${TOK}`)), TOK);
  assertEquals(tokenFrom(new Request("http://x/nx-mcp", { headers: { authorization: `Bearer ${TOK}` } })), TOK);
  assertEquals(tokenFrom(new Request("http://x/nx-mcp/nxm_kurz")), null);
});

Deno.test("initialize, tools/list, tools/call", async () => {
  let r = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", clientInfo: { name: "ChatGPT" } } });
  let j = await r.json();
  assertEquals(r.status, 200);
  assertEquals(j.result.protocolVersion, "2025-06-18");
  assert(j.result.capabilities.tools);
  assert(r.headers.get("mcp-session-id"));
  r = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  assertEquals(r.status, 202);
  j = await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
  assertEquals(j.result.tools.length, 2);
  assertEquals(j.result.tools[0].annotations.readOnlyHint, true);
  assertEquals(j.result.tools[1].annotations.readOnlyHint, false);
  assert(!("w" in j.result.tools[0]));
  j = await (await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_tasks", arguments: {} } })).json();
  assertEquals(j.result.isError, false);
  assertEquals(j.result.structuredContent.items[0].title, "A");
  j = await (await post({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "add_task", arguments: {} } })).json();
  assertEquals(j.result.isError, true);
  assert(j.result.content[0].text.includes("title"));
});

Deno.test("Falscher oder fehlender Link", async () => {
  let r = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, "/nx-mcp");
  assertEquals(r.status, 401);
  r = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, `/nx-mcp/nxm_${"b".repeat(48)}`);
  assertEquals(r.status, 401);
  assert((await r.json()).error.message.includes("ungültig"));
});

Deno.test("Unbekannte Methode, kaputtes JSON, Batch, GET", async () => {
  let j = await (await post({ jsonrpc: "2.0", id: 9, method: "sampling/createMessage" })).json();
  assertEquals(j.error.code, -32601);
  const r = await serve(new Request(`http://x/nx-mcp/${TOK}`, { method: "POST", body: "{kaputt" }), fake);
  assertEquals(r.status, 400);
  j = await (await post([{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }])).json();
  assertEquals(j.length, 1);
  const g = await serve(new Request(`http://x/nx-mcp/${TOK}`), fake);
  assertEquals((await g.json()).ok, true);
  const sse = await serve(new Request(`http://x/nx-mcp/${TOK}`, { headers: { accept: "text/event-stream" } }), fake);
  assertEquals(sse.status, 405);
});
