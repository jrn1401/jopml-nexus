#!/usr/bin/env node
// MCP-Server für Nexus Drawing Studio (stdio – läuft lokal beim Claude-Client, kein offener Netzwerk-Port).
//
// Umgebung:
//   NEXUS_DRAW_TOKEN       Zugangsschlüssel nxd_… aus Drawing Studio › Einstellungen (Nexus-Zeichnungen)
//   NEXUS_DRAW_DIR         alternativ/zusätzlich: Ordner mit .nexusdraw-/.excalidraw-Dateien
//   NEXUS_DRAW_ALLOW_WRITE "1" schaltet das Werkzeug create_drawing frei (Standard: nur lesen).
//                          Bei Nexus braucht der Schlüssel zusätzlich das Schreibrecht.
// Es gibt bewusst kein Löschen und kein Überschreiben bestehender Zeichnungen.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { analyze, contentFromDiagram, elementsOf, structured, svgOf } from "./drawings.ts";
import { emptyContent } from "../../src/core/doc.ts";
import { INBOX_PREFIX, vaultFromElements, vaultLinks, vaultOutline, VAULT_TITLE } from "../../src/core/vault.ts";
import { FolderSource, TokenSource, type Source } from "./sources.ts";

const VERSION = "1.0.0";

export async function buildServer(sources: Source[], allowWrite: boolean) {
  const server = new McpServer({ name: "nexus-drawing-studio", version: VERSION });
  const pick = (name?: string) => {
    if (!sources.length) throw new Error("Keine Quelle eingerichtet: NEXUS_DRAW_TOKEN oder NEXUS_DRAW_DIR setzen.");
    if (!name) return sources[0];
    const s = sources.find((x) => x.label.toLowerCase().startsWith(name.toLowerCase()));
    if (!s) throw new Error(`Quelle „${name}“ unbekannt. Verfügbar: ${sources.map((x) => x.label).join(", ")}`);
    return s;
  };
  const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
  const json = (v: unknown) => text(JSON.stringify(v, null, 2));
  const fail = (e: unknown) => ({ ...text(`Fehler: ${e instanceof Error ? e.message : String(e)}`), isError: true });
  const sourceArg = z.string().optional().describe(`Quelle: ${sources.map((s) => s.label).join(" | ") || "keine"} (Standard: erste)`);

  server.registerTool("list_drawings", {
    title: "Zeichnungen auflisten",
    description: "Listet Zeichnungen aus Nexus Drawing Studio (neueste zuerst), optional gefiltert nach Titel/Projekt.",
    inputSchema: { query: z.string().max(200).optional(), limit: z.number().int().min(1).max(200).optional(), source: sourceArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ query, limit, source }) => {
    try { return json(await pick(source).list(query, limit ?? 50)); } catch (e) { return fail(e); }
  });

  server.registerTool("read_drawing", {
    title: "Zeichnung lesen",
    description: "Liest eine Zeichnung im strukturierten Format „nexus-diagram“ (Elemente, Positionen, Größen, Verbindungen, Beschriftungen, Gruppen, Ebenen, Seiten) plus Gliederung. format=raw liefert die Original-Elemente.",
    inputSchema: { id: z.string().min(1).max(400), format: z.enum(["structured", "outline", "raw"]).optional(), source: sourceArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ id, format, source }) => {
    try {
      const d = await pick(source).get(id);
      if (format === "raw") return json({ id: d.id, title: d.title, rev: d.rev, content: d.content });
      const diagram = structured(d.content, { id: d.id, title: d.title, project: d.project, updated_at: d.updated_at });
      if (format === "outline") return text(`# ${d.title}\n\n${diagram.summary?.outline ?? ""}`);
      return json(diagram);
    } catch (e) { return fail(e); }
  });

  server.registerTool("analyze_drawing", {
    title: "Zeichnung analysieren",
    description: "Prüft eine Zeichnung: Anzahl der Formen/Verbindungen, Startknoten, Zyklen, unverbundene oder unbeschriftete Formen, offene Pfeile, Überlappungen, Ebenen, Seiten und Gliederung.",
    inputSchema: { id: z.string().min(1).max(400), source: sourceArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ id, source }) => {
    try {
      const d = await pick(source).get(id);
      return json({ id: d.id, title: d.title, ...analyze(structured(d.content, { id: d.id, title: d.title })) });
    } catch (e) { return fail(e); }
  });

  server.registerTool("export_drawing", {
    title: "Zeichnung exportieren",
    description: "Exportiert eine Zeichnung als SVG (Vektorgrafik), als nexus-diagram-JSON oder als Markdown-Briefing.",
    inputSchema: { id: z.string().min(1).max(400), format: z.enum(["svg", "json", "markdown"]), source: sourceArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ id, format, source }) => {
    try {
      const d = await pick(source).get(id);
      if (format === "svg") return text(svgOf(d.content));
      const diagram = structured(d.content, { id: d.id, title: d.title });
      if (format === "json") return json(diagram);
      return text(`# ${d.title}\n\n## Gliederung\n\n${diagram.summary?.outline ?? ""}\n\n## Struktur (nexus-diagram)\n\n\`\`\`json\n${JSON.stringify(diagram, null, 1)}\n\`\`\`\n`);
    } catch (e) { return fail(e); }
  });

  server.registerTool("read_vault", {
    title: "Ideen-Vault lesen",
    description: "Liest den Ideen-Vault (Mindmap aller Ideen) als Gliederung oder als JSON mit Notizen, Status, Schlagwörtern und Verknüpfungen.",
    inputSchema: { format: z.enum(["outline", "json"]).optional(), source: sourceArg },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ format, source }) => {
    try {
      const s = pick(source);
      const hits = (await s.list(VAULT_TITLE, 20)).filter((d) => d.title === VAULT_TITLE || d.title.startsWith(`${VAULT_TITLE}`));
      for (const h of hits) {
        const d = await s.get(h.id);
        const map = vaultFromElements(elementsOf(d.content));
        if (!map) continue;
        if (format === "json") return json({ id: d.id, nodes: map.nodes, links: vaultLinks(map) });
        return text(vaultOutline(map));
      }
      throw new Error("Kein Ideen-Vault gefunden. In Drawing Studio › Ideen-Vault einmal anlegen.");
    } catch (e) { return fail(e); }
  });

  if (allowWrite) {
    server.registerTool("add_ideas", {
      title: "Ideen in den Ideen-Vault",
      description: "Legt neue Ideen für den Ideen-Vault ab. Sie landen in einer Zeichnung „Ideen-Eingang …“; Drawing Studio ordnet sie beim nächsten Öffnen automatisch ein. Gezielt einordnen mit „Ast > Idee“. Bestehendes wird nie verändert.",
      inputSchema: {
        ideas: z.array(z.object({ text: z.string().min(1).max(300), note: z.string().max(8000).optional(), tags: z.array(z.string().max(30)).max(10).optional() })).min(1).max(100),
        from: z.string().max(40).optional().describe("Wer schreibt (z. B. claude, chatgpt, gemini)"),
        source: sourceArg,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ ideas, from, source }) => {
      try {
        const s = pick(source);
        if (!s.canWrite) throw new Error(`Die Quelle „${s.label}“ erlaubt kein Schreiben.`);
        const content = emptyContent();
        content.elements = ideas.map((i, n) => ({
          id: `idee-${n}`, type: "text", x: 0, y: n * 30, width: 300, height: 24, text: i.text.replace(/\n/g, " "), fontSize: 20,
          version: 1, versionNonce: n + 1, isDeleted: false, groupIds: [],
          customData: { ...(i.note ? { ideaNote: i.note } : {}), ...(i.tags?.length ? { ideaTags: i.tags } : {}), ideaSource: from ?? "claude" },
        })) as never;
        const title = `${INBOX_PREFIX} ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
        const r = await s.create(title, content, ideas.length);
        return json({ created: r, ideas: ideas.length, hint: "Die Ideen erscheinen im Ideen-Vault, sobald er in Drawing Studio geöffnet wird." });
      } catch (e) { return fail(e); }
    });

    server.registerTool("create_drawing", {
      title: "Neue Zeichnung erstellen",
      description: "Erstellt eine NEUE Zeichnung aus strukturierten Daten (Format nexus-diagram, version 1). Positionen sind optional: ohne x/y wird automatisch angeordnet (layout: down | right | tree | mindmap). Elemente: rectangle, rounded-rectangle, ellipse, circle, diamond, triangle, text, sticky-note, frame. Verbindungen: from/to (IDs), label, routing straight|curved|orthogonal. Bestehende Zeichnungen werden nie verändert.",
      inputSchema: {
        title: z.string().min(1).max(200),
        diagram: z.record(z.string(), z.unknown()).describe('{"format":"nexus-diagram","version":1,"elements":[{"id":"a","type":"rectangle","label":"Start"}],"connections":[{"from":"a","to":"b"}]}'),
        project: z.string().max(200).optional(),
        source: sourceArg,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ title, diagram, project, source }) => {
      try {
        const s = pick(source);
        if (!s.canWrite) throw new Error(`Die Quelle „${s.label}“ erlaubt kein Schreiben.`);
        const { content, elementCount, diagram: d } = contentFromDiagram({ format: "nexus-diagram", version: 1, ...diagram });
        const r = await s.create(title, content, elementCount, project);
        return json({ created: r, elements: d.elements.length, connections: d.connections?.length ?? 0, hint: "Die Zeichnung erscheint in Drawing Studio; beim ersten Öffnen werden die Formen erzeugt und bleiben voll bearbeitbar." });
      } catch (e) { return fail(e); }
    });
  }

  server.registerResource("format", "nexus-drawing://format", {
    title: "nexus-diagram Format",
    description: "Kurzbeschreibung des strukturierten Austauschformats",
    mimeType: "text/markdown",
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: FORMAT_DOC }] }));

  return server;
}

const FORMAT_DOC = `# nexus-diagram (Version 1)

\`\`\`json
{
  "format": "nexus-diagram", "version": 1,
  "document": { "title": "Login-Ablauf" },
  "layout": "down",
  "elements": [
    { "id": "start", "type": "ellipse", "label": "Start" },
    { "id": "ok", "type": "diamond", "label": "Eingeloggt?" },
    { "id": "dash", "type": "rectangle", "label": "Dashboard", "style": { "fill": "#ffec99" } }
  ],
  "connections": [
    { "from": "start", "to": "ok" },
    { "from": "ok", "to": "dash", "label": "ja", "routing": "orthogonal" }
  ]
}
\`\`\`

Typen: rectangle, rounded-rectangle, ellipse, circle, diamond, triangle, text, sticky-note, frame.
Optionale Felder je Element: x, y, width, height, angle, style {stroke, fill, strokeWidth, strokeStyle, fontSize, fontFamily}, layer, groups, page, locked.
Verbindungen: from, to, label, routing (straight | curved | orthogonal), startArrow, endArrow (arrow | none | triangle | dot | bar).
Ohne Positionen ordnet layout (down | right | tree | mindmap) automatisch an.
Vollständige Beschreibung: DRAWING_STUDIO_CLAUDE_INTEGRATION.md`;

async function main() {
  const sources: Source[] = [];
  const allowWrite = process.env.NEXUS_DRAW_ALLOW_WRITE === "1";
  const token = process.env.NEXUS_DRAW_TOKEN?.trim();
  if (token) {
    const t = new TokenSource(token);
    const who = await t.init().catch((e: Error) => { console.error(`Nexus-Schlüssel abgelehnt: ${e.message}`); return null; });
    if (who) { sources.push(t); console.error(`Nexus verbunden (Schlüssel „${who.name}“, Rechte: ${who.scopes.join(", ")}).`); }
  }
  if (process.env.NEXUS_DRAW_DIR) sources.push(new FolderSource(process.env.NEXUS_DRAW_DIR, allowWrite));
  if (!sources.length) console.error("Hinweis: keine Quelle eingerichtet (NEXUS_DRAW_TOKEN oder NEXUS_DRAW_DIR).");
  const server = await buildServer(sources, allowWrite);
  await server.connect(new StdioServerTransport());
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.ts")) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
