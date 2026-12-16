#!/usr/bin/env node
// MCP-Server für JOPML Nexus (stdio – läuft lokal beim KI-Programm, kein offener Port).
// Idee aus jrns Mindmap: „Schlüssel, die man bei sich in ChatGPT, Claude oder Gemini einträgt, und die KI kann das Programm nutzen“.
//
// Umgebung:
//   NEXUS_AGENT_KEY   Agenten-Schlüssel nxg_… (Nexus › KI-Netz › Agenten-Schlüssel). Nie ins Repo.
//   NEXUS_AGENT_FROM  Absender für Notizen (Standard: claude-desktop)
//   NEXUS_URL         optional, Standard: Nexus-Supabase
// Der Schlüssel kann nur: die eine App lesen (Status, Logs, Daten), Befehle aus ihrem Manifest einreihen, Notizen senden/lesen.
// Er kann nichts löschen, keine Schlüssel erzeugen und keine Shell-Befehle ausführen. Das prüft Nexus serverseitig.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const VERSION = "1.0.0";
export const DEFAULT_URL = "https://qeomooxbfpwvcprvmows.supabase.co";
// Öffentlicher anon-Schlüssel (steht auch in config.js) – gibt ohne nxg_-Schlüssel nichts frei
const ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFlb21vb3hiZnB3dmNwcnZtb3dzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMwMzYyNjAsImV4cCI6MjEwODYxMjI2MH0.zMz_jQZKvLJlBrRFaZgGGdd_drllyoEyjTS7cnzGDGE";

export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<unknown>;

export function makeRpc(key: string, url = DEFAULT_URL, f: typeof fetch = fetch): Rpc {
  return async (fn, args) => {
    if (!/^nxg_[A-Za-z0-9_-]{16,}$/.test(key)) throw new Error("NEXUS_AGENT_KEY fehlt oder ist kein Agenten-Schlüssel (nxg_…). In Nexus › KI-Netz › Agenten-Schlüssel erzeugen.");
    const r = await f(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_key: key, ...args }),
    });
    const body = await r.text();
    let j: unknown = null; try { j = body ? JSON.parse(body) : null; } catch { j = body; }
    if (!r.ok) throw new Error(`Nexus ${r.status}: ${(j as { message?: string })?.message ?? String(body).slice(0, 200)}`);
    return j;
  };
}

type App = { name?: string; status?: string; status_text?: string; version?: string; host?: string; last_seen?: string; metrics?: unknown; capabilities?: { commands?: { name: string; description?: string }[] } };
type AppResp = { app: App; logs: unknown[]; data: unknown; scopes: string[]; key_expires_at: string };

export function buildServer(rpc: Rpc, from = "claude-desktop") {
  const server = new McpServer({ name: "jopml-nexus", version: VERSION });
  const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
  const json = (v: unknown) => text(JSON.stringify(v, null, 2));
  const fail = (e: unknown) => ({ ...text(`Fehler: ${e instanceof Error ? e.message : String(e)}`), isError: true });
  const app = (logs = 1) => rpc("nx_ai_agent_app", { p_logs: logs }) as Promise<AppResp>;

  server.registerTool("app_status", {
    title: "App-Status lesen",
    description: "Status, Version, Kennzahlen und erlaubte Befehle der Nexus-App, an die der Schlüssel gebunden ist (z. B. Creator Suite).",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => {
    try {
      const d = await app(1); const a = d.app;
      return json({ name: a.name, status: a.status, status_text: a.status_text, version: a.version, host: a.host, last_seen: a.last_seen, metrics: a.metrics,
        commands: ["ping", ...(a.capabilities?.commands ?? []).map((c) => c.name)], key_expires_at: d.key_expires_at, scopes: d.scopes });
    } catch (e) { return fail(e); }
  });

  server.registerTool("app_logs", {
    title: "App-Logs lesen",
    description: "Die letzten Log-Einträge der App (neueste zuerst).",
    inputSchema: { limit: z.number().int().min(1).max(200).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async ({ limit }) => { try { return json((await app(limit ?? 30)).logs); } catch (e) { return fail(e); } });

  server.registerTool("app_data", {
    title: "Gespeicherte App-Daten lesen",
    description: "Daten, die die App in Nexus gespeichert hat (z. B. Einstellungen, letzte Ergebnisse).",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async () => { try { return json((await app(1)).data); } catch (e) { return fail(e); } });

  server.registerTool("app_command", {
    title: "Befehl an die App senden",
    description: "Reiht einen Befehl ein, den die App selbst in ihrem Manifest erlaubt (app_status zeigt die Liste). Die App holt ihn ab und meldet das Ergebnis in den Logs.",
    inputSchema: { action: z.string().min(1).max(60), params: z.record(z.string(), z.unknown()).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ action, params }) => {
    try { return json({ queued: await rpc("nx_ai_agent_command", { p_action: action, p_params: params ?? {} }) }); } catch (e) { return fail(e); }
  });

  server.registerTool("send_note", {
    title: "Notiz senden",
    description: "Schickt eine Nachricht in den Notizkanal von Nexus (z. B. an claude-code oder claude-chat). So sprechen verschiedene KIs miteinander.",
    inputSchema: { message: z.string().min(1).max(4000), to: z.string().max(40).optional(), ref: z.string().max(120).optional(), level: z.enum(["info", "warn", "error"]).optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  }, async ({ message, to, ref, level }) => {
    try { return json({ id: await rpc("nx_ai_agent_note", { p_message: message, p_from: from, p_to: to ?? null, p_ref: ref ?? null, p_level: level ?? "info" }) }); } catch (e) { return fail(e); }
  });

  server.registerTool("read_notes", {
    title: "Notizen lesen",
    description: "Liest Nachrichten aus dem Notizkanal, optional nur an einen Empfänger und ab einem Zeitpunkt (ISO).",
    inputSchema: { for: z.string().max(40).optional(), since: z.string().max(40).optional(), limit: z.number().int().min(1).max(200).optional() },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, async (a) => {
    try { return json(await rpc("nx_ai_agent_notes", { p_since: a.since ?? null, p_for: a.for ?? null, p_limit: a.limit ?? 50 })); } catch (e) { return fail(e); }
  });

  return server;
}

if (import.meta.main) {
  const key = (process.env.NEXUS_AGENT_KEY ?? "").trim();
  const server = buildServer(makeRpc(key, process.env.NEXUS_URL || DEFAULT_URL), process.env.NEXUS_AGENT_FROM || "claude-desktop");
  await server.connect(new StdioServerTransport());
}
