// JOPML Nexus – nx-mcp: Persönlicher KI-Link als Remote-MCP-Server (Streamable HTTP, nur JSON-Antworten).
//
// Adresse:  https://<projekt>.supabase.co/functions/v1/nx-mcp/<nxm_…>   (Token im Pfad = „Link“)
//      oder https://<projekt>.supabase.co/functions/v1/nx-mcp  mit  Authorization: Bearer nxm_…
// Nutzbar in ChatGPT (Einstellungen › Apps/Konnektoren › Entwicklermodus, Authentifizierung „Keine“),
// Claude (Einstellungen › Konnektoren › Eigener Konnektor), Gemini CLI (httpUrl) und allen MCP-Clients.
//
// Die Funktion prüft nichts selbst: Jeder Aufruf geht an die Datenbankfunktion nx_mcp_call (Token-Hash,
// Ablauf, Widerruf, Rate-Limit 120/min, nur Lesen/Schreiben laut Link, Daten nur des Link-Besitzers).
// Deploy mit verify_jwt = false (MCP-Clients senden kein Supabase-JWT).
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version, accept",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS, DELETE",
  "Access-Control-Expose-Headers": "mcp-session-id",
};
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BODY = 200_000;
const TOKEN = /^nxm_[0-9a-f]{48}$/;

const INSTRUCTIONS = [
  "Du bist mit dem persönlichen Konto des Nutzers in JOPML Nexus verbunden (Aufgaben, Events, Projekte, Websites, Ideen).",
  "Lies zuerst mit list_* nach, bevor du etwas anlegst, damit nichts doppelt entsteht.",
  "Events planen: create_event, danach Ablauf, Kosten, Einnahmen, Aufgaben und Schichten mit add_event_items.",
  "Websites: list_websites und get_website lesen, Verbesserungen als Aufgaben (add_task) oder Ideen (add_ideas) eintragen.",
  "Löschen ist über diesen Link nicht möglich.",
].join(" ");

const json = (o: unknown, s = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json", ...extra } });
const rpcErr = (id: unknown, code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function tokenFrom(req: Request): string | null {
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  if (TOKEN.test(last)) return last;
  const m = /^Bearer\s+(\S+)$/.exec(req.headers.get("authorization") ?? "");
  return m && TOKEN.test(m[1]) ? m[1] : null;
}

type Call = (tool: string, args: unknown, client: string | null) => Promise<unknown>;

export async function handle(msg: any, call: Call, client: { name: string | null }) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return rpcErr(msg?.id, -32600, "Ungültige Anfrage");
  const isNote = msg.id === undefined || msg.id === null;
  const { id, method, params } = msg;
  try {
    switch (method) {
      case "initialize": {
        client.name = String(params?.clientInfo?.name ?? "").slice(0, 40) || null;
        await call("whoami", {}, client.name); // Token sofort prüfen → klarer Fehler statt leerer Werkzeugliste
        const want = String(params?.protocolVersion ?? "");
        return { jsonrpc: "2.0", id, result: {
          protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "jopml-nexus", title: "JOPML Nexus", version: "1.0.0" },
          instructions: INSTRUCTIONS,
        } };
      }
      case "ping": return { jsonrpc: "2.0", id, result: {} };
      case "tools/list": {
        const tools = (await call("tools", {}, client.name)) as Array<Record<string, unknown>>;
        return { jsonrpc: "2.0", id, result: { tools: tools.map(({ name, description, inputSchema, w }) => ({
          name, description, inputSchema,
          annotations: { readOnlyHint: !w, destructiveHint: false, idempotentHint: !w, openWorldHint: false },
        })) } };
      }
      case "tools/call": {
        const name = String(params?.name ?? "");
        try {
          const out = await call(name, params?.arguments ?? {}, client.name);
          return { jsonrpc: "2.0", id, result: {
            content: [{ type: "text", text: JSON.stringify(out, null, 1) }],
            structuredContent: Array.isArray(out) ? { items: out } : out,
            isError: false,
          } };
        } catch (e) {
          return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: `Fehler: ${(e as Error).message}` }], isError: true } };
        }
      }
      case "resources/list": return { jsonrpc: "2.0", id, result: { resources: [] } };
      case "prompts/list": return { jsonrpc: "2.0", id, result: { prompts: [] } };
      default:
        if (isNote) return null; // notifications/initialized u. a.
        return rpcErr(id, -32601, `Methode nicht unterstützt: ${method}`);
    }
  } catch (e) {
    return rpcErr(id, -32001, (e as Error).message);
  }
}

export function makeCall(token: string): Call {
  return async (tool, args, client) => {
    const { data, error } = await db.rpc("nx_mcp_call", { p_token: token, p_tool: tool, p_args: args ?? {}, p_client: client });
    if (error) throw new Error(error.message);
    return data;
  };
}

export async function serve(req: Request, mk: (t: string) => Call = makeCall): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const token = tokenFrom(req);
  if (req.method === "GET") {
    // Kein Server-Push; GET ohne SSE-Wunsch zeigt eine kurze Info (hilft beim Testen im Browser)
    if ((req.headers.get("accept") ?? "").includes("text/event-stream")) return new Response(null, { status: 405, headers: CORS });
    return json({ name: "JOPML Nexus KI-Link (MCP)", ok: !!token, hint: token ? "Diese Adresse als MCP-Server (Streamable HTTP) eintragen." : "Token fehlt – Link in Nexus › KI-Link erzeugen." });
  }
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response(null, { status: 405, headers: CORS });
  if (!token) return json(rpcErr(null, -32001, "KI-Link fehlt oder ungültig – in Nexus › KI-Link erzeugen"), 401);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json(rpcErr(null, -32600, "Anfrage zu groß"), 413);
  let body: any;
  try { body = JSON.parse(raw); } catch { return json(rpcErr(null, -32700, "Kein gültiges JSON"), 400); }
  const call = mk(token);
  const client = { name: req.headers.get("user-agent")?.slice(0, 40) ?? null };
  const session = req.headers.get("mcp-session-id") ?? crypto.randomUUID();
  if (Array.isArray(body)) {
    const res = (await Promise.all(body.slice(0, 20).map((m) => handle(m, call, client)))).filter(Boolean);
    return res.length ? json(res, 200, { "mcp-session-id": session }) : new Response(null, { status: 202, headers: CORS });
  }
  const res = await handle(body, call, client);
  if (!res) return new Response(null, { status: 202, headers: CORS });
  const bad = "error" in res && (res.error as { code: number }).code === -32001;
  return json(res, bad ? 401 : 200, { "mcp-session-id": session });
}

if (import.meta.main) Deno.serve((req) => serve(req));
