// Ende-zu-Ende über das echte MCP-Protokoll (In-Memory-Transport): Werkzeuge, Rechte, Pfadschutz.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../src/server.ts";
import { FolderSource, TokenSource, type Source } from "../src/sources.ts";
import { mindMapFromOutline, mindMapToDiagram } from "../../src/core/mindmap.ts";
import { toSkeleton } from "../../src/core/structured.ts";
import { ideasFromInbox, VAULT_MAP_ID } from "../../src/core/vault.ts";
import { parseNativeOrExcalidraw } from "../../src/core/doc.ts";

const rect = (id: string, x: number, label?: string) => [
  { id, type: "rectangle", x, y: 0, width: 160, height: 80, version: 1, versionNonce: 1, isDeleted: false, groupIds: [], boundElements: label ? [{ id: `${id}-t`, type: "text" }] : [] },
  ...(label ? [{ id: `${id}-t`, type: "text", x, y: 30, width: 100, height: 20, text: label, containerId: id, version: 1, versionNonce: 1, isDeleted: false, groupIds: [] }] : []),
];
const sample = {
  type: "nexus-drawing", version: 1, document: { id: "d1", title: "Ablauf" },
  content: { type: "nexus-drawing", version: 1, appState: {}, files: {}, meta: { layers: [{ id: "default", name: "Ebene 1", visible: true, locked: false }], activeLayer: "default" },
    elements: [...rect("a", 0, "Start"), ...rect("b", 300, "Ziel"), ...rect("c", 600),
      { id: "ar", type: "arrow", x: 160, y: 40, width: 140, height: 0, points: [[0, 0], [140, 0]], startBinding: { elementId: "a" }, endBinding: { elementId: "b" }, endArrowhead: "arrow", version: 1, versionNonce: 1, isDeleted: false, groupIds: [] }] },
};

async function connect(sources: Source[], write: boolean) {
  const server = await buildServer(sources, write);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}
const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0].text);

test("Ordner: auflisten, lesen, analysieren, exportieren", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nds-"));
  await writeFile(join(dir, "Ablauf.nexusdraw"), JSON.stringify(sample));
  await writeFile(join(dir, "notizen.txt"), "nicht anzeigen");
  const c = await connect([new FolderSource(dir, false)], false);
  const tools = (await c.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(tools, ["analyze_drawing", "export_drawing", "list_drawings", "read_drawing", "read_vault"]);

  const list = JSON.parse(textOf(await c.callTool({ name: "list_drawings", arguments: {} })));
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "Ablauf.nexusdraw");

  const d = JSON.parse(textOf(await c.callTool({ name: "read_drawing", arguments: { id: "Ablauf.nexusdraw" } })));
  assert.equal(d.format, "nexus-diagram");
  assert.equal(d.connections.length, 1);
  assert.deepEqual(d.elements.filter((e: { label?: string }) => e.label).map((e: { label: string }) => e.label).sort(), ["Start", "Ziel"]);

  const a = JSON.parse(textOf(await c.callTool({ name: "analyze_drawing", arguments: { id: "Ablauf.nexusdraw" } })));
  assert.equal(a.shapes, 3);
  assert.equal(a.connections, 1);
  assert.deepEqual(a.roots, ["Start"]);
  assert.equal(a.isolated.length, 1);
  assert.equal(a.unlabeled, 1);
  assert.equal(a.cycles, 0);

  const svg = textOf(await c.callTool({ name: "export_drawing", arguments: { id: "Ablauf.nexusdraw", format: "svg" } }));
  assert.match(svg, /^<svg/);
  assert.match(svg, /Start/);
  const md = textOf(await c.callTool({ name: "export_drawing", arguments: { id: "Ablauf.nexusdraw", format: "markdown" } }));
  assert.match(md, /```json/);
});

test("Ordner: kein Zugriff außerhalb des Ordners", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nds-"));
  const c = await connect([new FolderSource(dir, false)], false);
  for (const id of ["../geheim.nexusdraw", "/etc/passwd", "a/../../x.excalidraw", "datei.txt"]) {
    const r = await c.callTool({ name: "read_drawing", arguments: { id } });
    assert.equal((r as { isError?: boolean }).isError, true, id);
  }
});

test("Schreiben nur mit NEXUS_DRAW_ALLOW_WRITE: neue Datei, nie überschreiben", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nds-"));
  const ro = await connect([new FolderSource(dir, false)], false);
  assert.ok(!(await ro.listTools()).tools.some((t) => t.name === "create_drawing"));

  const c = await connect([new FolderSource(dir, true)], true);
  const r = JSON.parse(textOf(await c.callTool({ name: "create_drawing", arguments: { title: "Architektur", diagram: {
    elements: [{ id: "web", type: "rectangle", label: "Web" }, { id: "api", type: "rectangle", label: "API" }, { id: "db", type: "ellipse", label: "DB" }],
    connections: [{ from: "web", to: "api", label: "HTTPS" }, { from: "api", to: "db" }] } } })));
  assert.equal(r.elements, 3);
  assert.equal(r.connections, 2);
  const files = await readdir(dir);
  assert.equal(files.length, 1);
  const saved = JSON.parse(await readFile(join(dir, files[0]), "utf8"));
  assert.equal(saved.type, "nexus-drawing");
  assert.ok(saved.content.skeleton.length >= 5);
  // gespeicherte, noch nie geöffnete Zeichnung ist trotzdem lesbar und analysierbar
  const a = JSON.parse(textOf(await c.callTool({ name: "analyze_drawing", arguments: { id: files[0] } })));
  assert.equal(a.connections, 2);
  assert.deepEqual(a.roots, ["Web"]);

  const bad = await c.callTool({ name: "create_drawing", arguments: { title: "x", diagram: { elements: [{ id: "a", type: "stern" }] } } });
  assert.equal((bad as { isError?: boolean }).isError, true);
});

test("Nexus-Schlüssel: Format geprüft, nur lesen ohne Schreibrecht, Aufruf über nx_draw_api", async () => {
  assert.throws(() => new TokenSource("abc"));
  const calls: { action: string; args: Record<string, unknown> }[] = [];
  const fake = (async (_url: string, init: { body: string }) => {
    const b = JSON.parse(init.body) as { p_token: string; p_action: string; p_args: Record<string, unknown> };
    calls.push({ action: b.p_action, args: b.p_args });
    const reply = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    if (b.p_action === "whoami") return reply({ name: "Claude", scopes: ["read"], expires_at: "2027-01-01" });
    if (b.p_action === "list") return reply([{ id: "11111111-1111-1111-1111-111111111111", title: "Plan", rev: 2 }]);
    if (b.p_action === "get") return reply({ id: "11111111-1111-1111-1111-111111111111", title: "Plan", rev: 2, content: sample.content });
    return new Response(JSON.stringify({ message: "Dieser Schlüssel darf nur lesen." }), { status: 403 });
  }) as unknown as typeof fetch;
  const t = new TokenSource(`nxd_${"a".repeat(48)}`, "https://example.invalid", "anon", fake);
  await t.init();
  const c = await connect([t], true);
  const list = JSON.parse(textOf(await c.callTool({ name: "list_drawings", arguments: { query: "pl" } })));
  assert.equal(list[0].title, "Plan");
  assert.equal(calls.find((x) => x.action === "list")?.args.query, "pl");
  const d = JSON.parse(textOf(await c.callTool({ name: "read_drawing", arguments: { id: "11111111-1111-1111-1111-111111111111" } })));
  assert.equal(d.connections.length, 1);
  const w = await c.callTool({ name: "create_drawing", arguments: { title: "x", diagram: { elements: [{ id: "a", type: "rectangle" }] } } });
  assert.equal((w as { isError?: boolean }).isError, true);
  assert.match(textOf(w), /erlaubt kein Schreiben/);
  assert.ok(!calls.some((x) => x.action === "create"), "ohne Schreibrecht darf nichts gesendet werden");
  const bad = await c.callTool({ name: "read_drawing", arguments: { id: "'; drop table" } });
  assert.equal((bad as { isError?: boolean }).isError, true);
});

test("Ideen-Vault: lesen und Ideen über den Eingang ablegen", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nds-"));
  const map = mindMapFromOutline("Meine Ideen\n- Nexus\n  - KI-Netz", VAULT_MAP_ID);
  const vault = { type: "nexus-drawing", version: 1, document: { id: "v1", title: "Ideen-Vault" },
    content: { type: "nexus-drawing", version: 1, appState: {}, files: {}, elements: [], skeleton: toSkeleton(mindMapToDiagram(map)), meta: { layers: [{ id: "default", name: "Ebene 1", visible: true, locked: false }] } } };
  await writeFile(join(dir, "Ideen-Vault.nexusdraw"), JSON.stringify(vault));
  const c = await connect([new FolderSource(dir, true)], true);
  const outline = textOf(await c.callTool({ name: "read_vault", arguments: {} }));
  assert.match(outline, /# Meine Ideen/);
  assert.match(outline, / {2}- KI-Netz/);
  const r = JSON.parse(textOf(await c.callTool({ name: "add_ideas", arguments: { from: "chatgpt", ideas: [{ text: "Nexus > Apple-Login", note: "später" }, { text: "Tokens teilen" }] } })));
  assert.equal(r.ideas, 2);
  const inboxFile = (await readdir(dir)).find((f) => f.startsWith("Ideen-Eingang"))!;
  const inbox = parseNativeOrExcalidraw(JSON.parse(await readFile(join(dir, inboxFile), "utf8")));
  assert.match(inbox.title ?? "", /^Ideen-Eingang /);
  const ideas = ideasFromInbox(inbox.content);
  assert.deepEqual(ideas.map((i) => i.text), ["Nexus > Apple-Login", "Tokens teilen"]);
  assert.equal(ideas[0].note, "später");
  assert.equal(ideas[0].source, "chatgpt");
});
