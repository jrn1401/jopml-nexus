// JOPML Nexus – nx-api: Verbindungen (Schlüssel erkennen, prüfen, importieren), KI für alle Nutzer, stündlicher Abruf.
// Auth: Supabase-JWT eines angemeldeten Nutzers mit bestätigter E-Mail (jeder sieht nur seine Daten) – oder x-cc-key mit Scope „sync“ (Cron).
// Schlüssel werden ausschließlich im Supabase Vault gespeichert (cc_conn_store) und nie an den Browser zurückgegeben.
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { autoModel, LEGAL_HINT } from "./autopick.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const AI_DAILY = Number(Deno.env.get("NX_AI_DAILY_LIMIT") ?? 30);
const AI_GUEST = 10;
const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("CC_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-cc-key, content-type, apikey, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
class HttpErr extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }
const UA = { "User-Agent": "jopml-nexus" };

type Item = { source_key: string; kind: string; name: string; url?: string | null; description?: string; status?: string; metadata?: Record<string, unknown> };
type Provider = {
  label: string; kind: string; detect: RegExp | null;
  validate: (s: string) => Promise<{ account: string; meta?: Record<string, unknown> }>;
  sync: (s: string) => Promise<Item[]>;
  ai?: boolean;
};

async function getJson(url: string, headers: Record<string, string>, what: string) {
  const r = await fetch(url, { headers: { ...UA, Accept: "application/json", ...headers } });
  if (!r.ok) {
    await r.body?.cancel();
    throw new HttpErr(r.status === 401 || r.status === 403 ? 400 : 502,
      `${what}: ${r.status === 401 || r.status === 403 ? "Schlüssel ungültig, abgelaufen oder ohne Leserechte" : r.status === 429 ? "zu viele Anfragen – später erneut" : `HTTP ${r.status}`}`);
  }
  return await r.json();
}
const httpsOrNull = (u: unknown) => (typeof u === "string" && /^https?:\/\//.test(u) ? u.slice(0, 500) : null);

// ---------------- Anbieter ----------------
const P: Record<string, Provider> = {
  netlify: {
    label: "Netlify", kind: "website", detect: /^nfp_[A-Za-z0-9]{20,}$/,
    async validate(s) { const u = await getJson("https://api.netlify.com/api/v1/user", { Authorization: `Bearer ${s}` }, "Netlify"); return { account: u.full_name || u.email || u.slug || "Netlify-Konto" }; },
    async sync(s) {
      const H = { Authorization: `Bearer ${s}` };
      const sites = await getJson("https://api.netlify.com/api/v1/sites?filter=all&per_page=100", H, "Netlify");
      const out: Item[] = [];
      for (const x of sites.slice(0, 60)) {
        let last: any = null;
        try { last = (await getJson(`https://api.netlify.com/api/v1/sites/${x.id}/deploys?per_page=1`, H, "Netlify"))[0] ?? null; } catch { /* */ }
        const st = last?.state ?? x.published_deploy?.state ?? "unknown";
        out.push({ source_key: `netlify:${x.id}`, kind: "website", name: x.name, url: httpsOrNull(x.ssl_url || x.url),
          description: `Netlify-Website${x.build_settings?.repo_url ? ` · Repo ${x.build_settings.repo_url}` : ""}`,
          status: st === "ready" ? "active" : st === "error" ? "error" : ["building", "enqueued", "processing"].includes(st) ? "building" : "active",
          metadata: { deploy_state: st, last_deploy: last?.published_at ?? last?.created_at ?? null, admin_url: httpsOrNull(x.admin_url), repo: x.build_settings?.repo_url ?? null, domain: x.custom_domain ?? null } });
      }
      return out;
    },
  },
  github: {
    label: "GitHub", kind: "repo", detect: /^(ghp_|gho_|ghu_|github_pat_)[A-Za-z0-9_]{20,}$/,
    async validate(s) { const u = await getJson("https://api.github.com/user", { Authorization: `Bearer ${s}`, "X-GitHub-Api-Version": "2022-11-28" }, "GitHub"); return { account: u.login }; },
    async sync(s) {
      const out: Item[] = [];
      for (let page = 1; page <= 3; page++) {
        const repos = await getJson(`https://api.github.com/user/repos?per_page=100&sort=updated&page=${page}`, { Authorization: `Bearer ${s}`, "X-GitHub-Api-Version": "2022-11-28" }, "GitHub");
        for (const r of repos) out.push({ source_key: `github:${r.id}`, kind: "repo", name: r.full_name, url: httpsOrNull(r.html_url), description: String(r.description ?? "").slice(0, 600),
          status: r.archived ? "archived" : "active",
          metadata: { language: r.language, stars: r.stargazers_count, private: r.private, pushed_at: r.pushed_at, homepage: httpsOrNull(r.homepage), default_branch: r.default_branch, open_issues: r.open_issues_count } });
        if (repos.length < 100) break;
      }
      return out;
    },
  },
  vercel: {
    label: "Vercel", kind: "website", detect: null,
    async validate(s) { const u = await getJson("https://api.vercel.com/v2/user", { Authorization: `Bearer ${s}` }, "Vercel"); return { account: u.user?.username || u.user?.email || "Vercel-Konto" }; },
    async sync(s) {
      const d = await getJson("https://api.vercel.com/v9/projects?limit=100", { Authorization: `Bearer ${s}` }, "Vercel");
      return (d.projects ?? []).map((p: any) => {
        const dep = p.latestDeployments?.[0];
        const st = dep?.readyState ?? "UNKNOWN";
        const host = p.targets?.production?.alias?.[0] ?? dep?.url ?? null;
        return { source_key: `vercel:${p.id}`, kind: "website", name: p.name, url: host ? `https://${host}` : null, description: `Vercel-Projekt${p.framework ? ` (${p.framework})` : ""}`,
          status: st === "READY" ? "active" : st === "ERROR" ? "error" : ["BUILDING", "QUEUED", "INITIALIZING"].includes(st) ? "building" : "active",
          metadata: { deploy_state: st, last_deploy: dep?.createdAt ? new Date(dep.createdAt).toISOString() : null, framework: p.framework ?? null } };
      });
    },
  },
  supabase: {
    label: "Supabase", kind: "database", detect: /^sbp_[A-Za-z0-9]{30,}$/,
    async validate(s) { const d = await getJson("https://api.supabase.com/v1/projects", { Authorization: `Bearer ${s}` }, "Supabase"); return { account: `${d.length} Projekt(e)` }; },
    async sync(s) {
      const d = await getJson("https://api.supabase.com/v1/projects", { Authorization: `Bearer ${s}` }, "Supabase");
      return d.map((p: any) => ({ source_key: `supabase:${p.id ?? p.ref}`, kind: "database", name: p.name, url: `https://supabase.com/dashboard/project/${p.id ?? p.ref}`,
        description: `Supabase-Projekt · Region ${p.region}`, status: String(p.status).startsWith("ACTIVE") ? "active" : String(p.status).includes("PAUSED") ? "paused" : "error",
        metadata: { region: p.region, db_status: p.status, created_at: p.created_at } }));
    },
  },
  eventfrog: {
    label: "Eventfrog", kind: "event", detect: /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/,
    async validate(s) { const d = await getJson("https://api.eventfrog.net/organizer/v1/events?perPage=1", { Authorization: `Bearer ${s}` }, "Eventfrog (Organizer-Key mit Lesezugriff nötig)"); return { account: `${d.totalNumberOfResources ?? 0} Event(s)` }; },
    async sync(s) {
      const H = { Authorization: `Bearer ${s}` };
      const t = (o: any) => (o?.localizedInfo ?? []).find((x: any) => String(x.locale ?? "").startsWith("de"))?.title ?? (o?.localizedInfo ?? [])[0]?.title ?? "";
      const evs = (await getJson("https://api.eventfrog.net/organizer/v1/events?perPage=100", H, "Eventfrog")).data ?? [];
      const out: Item[] = [];
      for (const e of evs.filter((x: any) => !x.endDate || Date.parse(x.endDate) > Date.now() - 60 * 86400_000).slice(0, 5)) {
        const cats = (await getJson(`https://api.eventfrog.net/organizer/v1/events/${e.id}/ticketcategories?perPage=1000`, H, "Eventfrog")).data ?? [];
        const trx = (await getJson(`https://api.eventfrog.net/organizer/v1/events/${e.id}/tickettransactions?perPage=1000`, H, "Eventfrog")).data ?? [];
        const tiers = new Map<number, any>(cats.map((c: any) => [c.id, { name: t(c) || `Kategorie ${c.id}`, sold: 0, revenue: 0, capacity: c.totalNumberOfTickets ?? null }]));
        let cancelled = 0;
        for (const x of trx) for (const k of x.tickets ?? []) {
          if (k.cancelled) { cancelled++; continue; }
          const ti = tiers.get(k.categoryId) ?? { name: `Kategorie ${k.categoryId}`, sold: 0, revenue: 0, capacity: null };
          ti.sold++; ti.revenue += (Number(k.price) || 0) / 100; tiers.set(k.categoryId, ti);
        }
        const list = [...tiers.values()].map((x) => ({ ...x, revenue: Math.round(x.revenue * 100) / 100 }));
        const sold = list.reduce((a, x) => a + x.sold, 0);
        out.push({ source_key: `eventfrog:${e.id}`, kind: "event", name: t(e) || `Event ${e.id}`, url: null,
          description: `Eventfrog-Event am ${e.beginDate ? new Date(e.beginDate).toLocaleString("de-DE", { timeZone: e.timeZone || "Europe/Berlin" }) : "?"} · ${sold} Tickets verkauft`,
          status: "active", metadata: { begin: e.beginDate, end: e.endDate, tickets: { sold, revenue: list.reduce((a, x) => a + x.revenue, 0), cancelled, tiers: list, as_of: new Date().toISOString() } } });
      }
      return out;
    },
  },
  groq: {
    label: "Groq (KI)", kind: "ai", detect: /^gsk_[A-Za-z0-9]{20,}$/, ai: true,
    async validate(s) { const d = await getJson("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${s}` }, "Groq"); return { account: `${(d.data ?? []).length} Modelle` }; },
    async sync(s) { const d = await getJson("https://api.groq.com/openai/v1/models", { Authorization: `Bearer ${s}` }, "Groq"); return [aiItem("groq", "Groq", (d.data ?? []).map((m: any) => m.id))]; },
  },
  gemini: {
    label: "Google Gemini (KI)", kind: "ai", detect: /^AIza[0-9A-Za-z_\-]{30,}$/, ai: true,
    async validate(s) { const d = await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": s }, "Gemini"); return { account: `${(d.models ?? []).length} Modelle` }; },
    async sync(s) { const d = await getJson("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { "x-goog-api-key": s }, "Gemini"); return [aiItem("gemini", "Google Gemini", (d.models ?? []).map((m: any) => String(m.name).replace("models/", "")))]; },
  },
  openai: {
    label: "OpenAI (KI)", kind: "ai", detect: /^sk-(?!ant-)(proj-|svcacct-|admin-)?[A-Za-z0-9_\-]{20,}$/, ai: true,
    async validate(s) { const d = await getJson("https://api.openai.com/v1/models", { Authorization: `Bearer ${s}` }, "OpenAI"); return { account: `${(d.data ?? []).length} Modelle` }; },
    async sync(s) { const d = await getJson("https://api.openai.com/v1/models", { Authorization: `Bearer ${s}` }, "OpenAI"); return [aiItem("openai", "OpenAI", (d.data ?? []).map((m: any) => m.id))]; },
  },
  nvidia: {
    label: "NVIDIA (KI)", kind: "ai", detect: /^nvapi-[A-Za-z0-9_\-]{20,}$/, ai: true,
    async validate(s) { const d = await getJson("https://integrate.api.nvidia.com/v1/models", { Authorization: `Bearer ${s}` }, "NVIDIA"); return { account: `${(d.data ?? []).length} Modelle` }; },
    async sync(s) { const d = await getJson("https://integrate.api.nvidia.com/v1/models", { Authorization: `Bearer ${s}` }, "NVIDIA"); return [aiItem("nvidia", "NVIDIA", (d.data ?? []).map((m: any) => m.id))]; },
  },
  anthropic: {
    label: "Anthropic Claude", kind: "ai", detect: /^sk-ant-[A-Za-z0-9_\-]{20,}$/,
    async validate(s) {
      if (s.startsWith("sk-ant-admin")) { await getJson("https://api.anthropic.com/v1/organizations/api_keys?limit=1", { "x-api-key": s, "anthropic-version": "2023-06-01" }, "Anthropic Admin-API"); return { account: "Admin-Schlüssel (Verbrauch)" }; }
      const d = await getJson("https://api.anthropic.com/v1/models?limit=100", { "x-api-key": s, "anthropic-version": "2023-06-01" }, "Anthropic"); return { account: `${(d.data ?? []).length} Modelle` };
    },
    async sync(s) {
      const H = { "x-api-key": s, "anthropic-version": "2023-06-01" };
      if (!s.startsWith("sk-ant-admin")) { const d = await getJson("https://api.anthropic.com/v1/models?limit=100", H, "Anthropic"); return [aiItem("anthropic", "Anthropic Claude", (d.data ?? []).map((m: any) => m.id))]; }
      const start = new Date(Date.now() - 30 * 86400_000); start.setUTCHours(0, 0, 0, 0);
      const d = await getJson(`https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=${encodeURIComponent(start.toISOString())}&bucket_width=1d&limit=31`, H, "Anthropic Admin-API");
      let inp = 0, outp = 0;
      for (const b of d.data ?? []) for (const r of b.results ?? []) { inp += (r.uncached_input_tokens ?? 0) + (r.cache_read_input_tokens ?? 0) + (r.cache_creation?.ephemeral_5m_input_tokens ?? 0) + (r.cache_creation?.ephemeral_1h_input_tokens ?? 0); outp += r.output_tokens ?? 0; }
      return [{ source_key: "anthropic:usage", kind: "ai", name: "Claude API – Verbrauch 30 Tage", url: "https://console.anthropic.com/", description: `${inp.toLocaleString("de-DE")} Eingabe- und ${outp.toLocaleString("de-DE")} Ausgabe-Tokens in 30 Tagen (Anthropic Admin-API).`, status: "active", metadata: { input_tokens: inp, output_tokens: outp } }];
    },
  },
};
function aiItem(provider: string, name: string, models: string[]): Item {
  return { source_key: `${provider}:account`, kind: "ai", name: `${name} – API-Zugang`, url: null, description: `${models.length} Modelle verfügbar. Wird für deinen KI-Assistenten verwendet.`, status: "active", metadata: { models: models.slice(0, 60) } };
}

// Schlüssel aus beliebigem Text herausziehen und Anbieter erkennen
// Schlüssel ohne eindeutiges Präfix (Eventfrog = UUID, Vercel = 24 Zeichen) sehen aus wie normale IDs –
// sie zählen nur, wenn der Text erkennbar von einem Schlüssel spricht (sonst blockiert jede Event-/Projekt-ID die KI).
const AMBIG = new Set(["eventfrog"]);
const KEY_TALK = /(api[\s-]?key|schl(ü|ue)ssel|token|eventfrog|vercel|verbind)/i;
function extract(text: string, loose = KEY_TALK.test(String(text))): { secret: string; providers: string[] }[] {
  const tokens = [...new Set(String(text).split(/[\s"'`,;:<>()\[\]{}=]+/).map((t) => t.trim()).filter((t) => t.length >= 20 && t.length <= 300))];
  const out: { secret: string; providers: string[] }[] = [];
  for (const t of tokens) {
    const hits = Object.entries(P).filter(([k, p]) => p.detect?.test(t) && (loose || !AMBIG.has(k))).map(([k]) => k);
    if (hits.length) out.push({ secret: t, providers: hits });
    else if (loose && /^[A-Za-z0-9]{24}$/.test(t) && /[0-9]/.test(t) && /[A-Za-z]/.test(t)) out.push({ secret: t, providers: ["vercel"] });
  }
  return out.slice(0, 5);
}
// Eindeutige Schlüssel (mit Präfix) aus Texten für die KI entfernen, statt die Anfrage abzulehnen
const redactKeys = (text: string) => { let t = text; for (const f of extract(text, false)) t = t.split(f.secret).join("[Schlüssel entfernt]"); return t; };

// ---------------- Speicher: Nutzerbereich (nx_projects), beim Admin zusätzlich ins Control Center ----------------
const CC_CAT: Record<string, string> = { website: "website", repo: "code", event: "event", ai: "ai", database: "server", app: "software", other: "other" };
async function store(db: SupabaseClient, owner: string, isAdmin: boolean, connId: string, provider: string, items: Item[]) {
  const now = new Date().toISOString();
  let changed = 0;
  const { data: prev } = await db.from("nx_projects").select("source_key,status,metadata").eq("owner_id", owner).eq("connection_id", connId);
  const pm = new Map((prev ?? []).map((r: any) => [r.source_key, r]));
  const rows = items.map((i) => ({ owner_id: owner, source_key: i.source_key, connection_id: connId, provider, kind: i.kind, name: i.name.slice(0, 120),
    description: (i.description ?? "").slice(0, 4000), url: i.url ?? null, status: i.status ?? "active", metadata: { ...(i.metadata ?? {}), synced_at: now }, updated_at: now }));
  for (const r of rows) { const o: any = pm.get(r.source_key); if (!o || o.status !== r.status || JSON.stringify(o.metadata?.tickets ?? null) !== JSON.stringify((r.metadata as any).tickets ?? null)) changed++; }
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from("nx_projects").upsert(rows.slice(i, i + 200), { onConflict: "owner_id,source_key" });
    if (error) throw new HttpErr(500, `Speichern fehlgeschlagen: ${error.message}`);
  }
  if (isAdmin) {
    for (const i of items.filter((x) => x.kind !== "event").slice(0, 100)) {
      const slug = `${provider}-${i.name}`.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, 60);
      const old: any = pm.get(i.source_key);
      if (old && old.status === (i.status ?? "active")) continue;   // unverändert → Control Center nicht anfassen
      await db.rpc("cc_project_upsert", { p: { slug: slug.length >= 2 ? slug : `${provider}-projekt`, name: i.name.slice(0, 120), category: CC_CAT[i.kind] ?? "other", project_type: i.kind,
        status: i.status === "error" ? "error" : i.status === "archived" ? "archived" : i.status === "building" ? "development" : i.status === "paused" ? "paused" : "active",
        tags: [provider, i.kind], description: `${i.description ?? ""}${i.url ? `\n${i.url}` : ""}`.slice(0, 4000), metadata: { ...(i.metadata ?? {}), provider, url: i.url ?? null, source_key: i.source_key },
        modules: i.url ? [{ name: "Links", module_type: "links", config: { items: [{ title: "Öffnen", url: i.url }] } }] : [] } });
    }
  }
  return { items: rows.length, changed };
}

async function syncConnection(db: SupabaseClient, conn: any, isAdmin: boolean) {
  const prov = P[conn.provider];
  if (!prov) throw new HttpErr(400, "Unbekannter Anbieter.");
  const { data: secret } = await db.rpc("cc_conn_secret", { p_id: conn.id });
  if (!secret) throw new HttpErr(500, "Schlüssel nicht gefunden – Verbindung bitte neu anlegen.");
  try {
    const items = await prov.sync(secret as string);
    const r = await store(db, conn.owner_id, isAdmin, conn.id, conn.provider, items);
    await db.from("cc_connections").update({ status: "connected", last_sync: new Date().toISOString(), last_error: null, meta: { ...(conn.meta ?? {}), items: r.items } }).eq("id", conn.id);
    return { connection_id: conn.id, provider: conn.provider, ...r };
  } catch (e) {
    const msg = e instanceof HttpErr ? e.message : "Abruf fehlgeschlagen";
    await db.from("cc_connections").update({ status: "error", last_sync: new Date().toISOString(), last_error: msg.slice(0, 300) }).eq("id", conn.id);
    throw e instanceof HttpErr ? e : new HttpErr(502, msg);
  }
}

// ---------------- KI für Nutzer (eigener Schlüssel oder Plattform mit Tageslimit) ----------------
// Wählbare Modelle (Anbieter:Modell). „auto“ = schnellstes verfügbares.
const MODELS: { id: string; provider: string; model: string; label: string; note: string }[] = [
  { id: "gemini:gemini-flash-lite-latest", provider: "gemini", model: "gemini-flash-lite-latest", label: "Gemini Flash Lite", note: "sehr schnell, sparsam" },
  { id: "gemini:gemini-flash-latest", provider: "gemini", model: "gemini-flash-latest", label: "Gemini Flash", note: "ausgewogen, gut für Texte" },
  { id: "gemini:gemini-2.5-pro", provider: "gemini", model: "gemini-2.5-pro", label: "Gemini Pro", note: "gründlich – nur mit eigenem Schlüssel" },
  { id: "groq:llama-3.3-70b-versatile", provider: "groq", model: "llama-3.3-70b-versatile", label: "Llama 3.3 70B (Groq)", note: "sehr schnell" },
  { id: "groq:openai/gpt-oss-120b", provider: "groq", model: "openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq)", note: "stark im Planen" },
  { id: "openai:gpt-4.1-mini", provider: "openai", model: "gpt-4.1-mini", label: "GPT-4.1 mini (OpenAI)", note: "nur mit eigenem Schlüssel" },
  { id: "nvidia:meta/llama-3.3-70b-instruct", provider: "nvidia", model: "meta/llama-3.3-70b-instruct", label: "Llama 3.3 70B (NVIDIA)", note: "zuverlässig, gutes Deutsch" },
  { id: "nvidia:nvidia/llama-3.3-nemotron-super-49b-v1.5", provider: "nvidia", model: "nvidia/llama-3.3-nemotron-super-49b-v1.5", label: "Nemotron Super 49B (NVIDIA)", note: "stark im Planen und Rechnen" },
  { id: "nvidia:openai/gpt-oss-120b", provider: "nvidia", model: "openai/gpt-oss-120b", label: "GPT-OSS 120B (NVIDIA)", note: "gründlich" },
  { id: "nvidia:qwen/qwen3-next-80b-a3b-instruct", provider: "nvidia", model: "qwen/qwen3-next-80b-a3b-instruct", label: "Qwen3 Next 80B (NVIDIA)", note: "schnell, mehrsprachig" },
  { id: "local:auto", provider: "local", model: "auto", label: "Mein PC (lokale KI)", note: "läuft auf deinem Rechner – nur für dich" },
];
const NV_BASE = "https://integrate.api.nvidia.com/v1";
const NV_MODELS = ["meta/llama-3.3-70b-instruct", "nvidia/llama-3.3-nemotron-super-49b-v1.5", "openai/gpt-oss-120b", "qwen/qwen3-next-80b-a3b-instruct"];
// NVIDIA-Schlüssel der Plattform: üblicher Name oder jeder Wert im Format nvapi-…
function nvidiaKey(): string | null {
  for (const n of ["NVIDIA_API_KEY", "NVIDIA_KEY", "NV_API_KEY", "NVIDIA_NIM_API_KEY", "NGC_API_KEY", "NVAPI_KEY"]) { const v = Deno.env.get(n); if (v) return v.trim(); }
  try { for (const [k, v] of Object.entries(Deno.env.toObject())) if (/NVIDIA|NVAPI/i.test(k) && v) return v.trim(); for (const v of Object.values(Deno.env.toObject())) if (/^nvapi-[A-Za-z0-9_-]{20,}$/.test(v.trim())) return v.trim(); } catch { /* kein Zugriff */ }
  return null;
}
// Lokale KI auf dem eigenen Gerät (nur Admin = Besitzer der Geräte): Auftrag über den Agenten, kein offener Port
const SVC = createClient(URL_, SERVICE, { auth: { persistSession: false } });
async function localServer(): Promise<{ id: string; name: string; models: string[] } | null> {
  const { data } = await SVC.from("cc_servers").select("id,name,metadata").limit(50);
  const now = Date.now();
  const ok = (data ?? []).filter((x: any) => x.metadata?.hosting?.ai === true && now - Date.parse(x.metadata?.device_seen ?? x.metadata?.hosting_seen ?? 0) < 3 * 60_000)
    .sort((a: any, b: any) => Date.parse(b.metadata?.device_seen ?? 0) - Date.parse(a.metadata?.device_seen ?? 0));
  return ok[0] ? { id: ok[0].id, name: ok[0].name, models: ok[0].metadata?.hosting?.ai_models ?? [] } : null;
}
async function localAI(system: string, msgs: { role: string; text: string }[], asJson: boolean, maxTok: number) {
  const srv = await localServer();
  if (!srv) return null;
  const { data: req, error } = await SVC.from("cc_device_requests").insert({ server_id: srv.id, kind: "ai", path: "chat",
    args: { json: asJson, max_tokens: maxTok, messages: [{ role: "system", content: system.slice(0, 60000) }, ...msgs.map((m) => ({ role: m.role, content: m.text.slice(0, 20000) }))] } }).select("id").single();
  if (error || !req) return null;
  const end = Date.now() + 120_000;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, 1200));
    const { data: d } = await SVC.from("cc_device_requests").select("status,result,error").eq("id", req.id).single();
    if (d?.status === "done" && d.result?.text) return { text: String(d.result.text), model: `${srv.name}: ${String(d.result.model ?? "lokal")}`, tokens: Number(d.result.tokens) || 0 };
    if (d?.status === "error") { console.error("local ai", d.error); return null; }
  }
  await SVC.from("cc_device_requests").update({ status: "error", error: "Zeitüberschreitung", done_at: new Date().toISOString() }).eq("id", req.id).in("status", ["pending", "sent"]);
  return null;
}
type OwnKey = { provider: string; key: string };
// Eigene KI-Schlüssel: beliebig viele (auch mehrere pro Anbieter, z. B. mehrere Gemini-Konten).
// Reihenfolge wechselt jede Minute, damit sich die Last verteilt; ist einer am Limit, nimmt Nexus automatisch den nächsten.
async function ownKeys(db: SupabaseClient, conns: any[] | null): Promise<OwnKey[] | null> {
  const list = (conns ?? []).filter((c: any) => ["groq", "gemini", "openai", "nvidia"].includes(c.provider) && c.status !== "error").slice(0, 10);
  const keys = (await Promise.all(list.map(async (c: any) => { const { data: k } = await db.rpc("cc_conn_secret", { p_id: c.id }); return k ? { provider: c.provider, key: String(k) } : null; }))).filter(Boolean) as OwnKey[];
  if (!keys.length) return null;
  const off = Math.floor(Date.now() / 60_000) % keys.length;
  return [...keys.slice(off), ...keys.slice(0, off)];
}
async function llm(system: string, msgs: { role: string; text: string }[], ownIn: OwnKey | OwnKey[] | null, asJson = false, prefer = "auto", maxTok = 2000, admin = false) {
  const owns: OwnKey[] = Array.isArray(ownIn) ? ownIn : ownIn ? [ownIn] : [];
  const pick = MODELS.find((m) => m.id === prefer);
  if (pick?.provider === "local") {
    if (!admin) throw new HttpErr(403, "Die lokale KI steht nur dem Besitzer des Geräts zur Verfügung.");
    const o = await localAI(system, msgs, asJson, maxTok);
    if (o) return { ...o, provider: "local", own: true };
    // bewusst KEIN Ausweichen in die Cloud: lokal gewählt heißt, die Daten verlassen das eigene Gerät nicht
    throw new HttpErr(503, "Dein PC antwortet gerade nicht (Agent aus oder lokale KI nicht gestartet). Starte ihn oder wähle oben ein anderes Modell.");
  }
  const call = async (provider: string, key: string) => {
    if (provider === "gemini") {
      const list = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-flash-latest"];
      if (pick?.provider === "gemini" && (pick.model !== "gemini-2.5-pro" || owns.some((o) => o.key === key))) list.unshift(pick.model);
      for (const model of [...new Set(list)]) {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.text }] })), generationConfig: { temperature: 0.3, maxOutputTokens: maxTok, ...(asJson ? { responseMimeType: "application/json" } : {}) } }) });
        if (!r.ok) { await r.body?.cancel(); continue; }
        const d = await r.json();
        const text = (d?.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join("").trim();
        if (text) return { text, model, tokens: d?.usageMetadata?.totalTokenCount ?? 0 };
      }
      return null;
    }
    const base = provider === "groq" ? "https://api.groq.com/openai/v1" : provider === "nvidia" ? NV_BASE : "https://api.openai.com/v1";
    let models = provider === "openai" ? ["gpt-4.1-mini", "gpt-4o-mini"] : provider === "nvidia" ? NV_MODELS : ["openai/gpt-oss-120b", "llama-3.3-70b-versatile", "openai/gpt-oss-20b"];
    if (pick?.provider === provider) models = [...new Set([pick.model, ...models])];
    for (const model of models) {
      const r = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, temperature: 0.3, max_tokens: maxTok, ...(asJson ? { response_format: { type: "json_object" } } : {}), messages: [{ role: "system", content: system }, ...msgs.map((m) => ({ role: m.role, content: m.text }))] }) });
      if (!r.ok) { await r.body?.cancel(); continue; }
      const d = await r.json();
      const text = String(d?.choices?.[0]?.message?.content ?? "").trim();
      if (text) return { text, model, tokens: d?.usage?.total_tokens ?? 0 };
    }
    models = [];
    return null;
  };
  for (const k of owns.filter((x) => !pick || pick.provider === x.provider)) { const o = await call(k.provider, k.key); if (o) return { ...o, provider: k.provider, own: true }; }
  // gewähltes Plattform-Modell zuerst (Pro-Modelle nur mit eigenem Schlüssel)
  const order: [string, string][] = [["gemini", "GEMINI_API_KEY"], ["groq", "GROQ_API_KEY"], ["nvidia", "*nvidia"]];
  if (pick?.provider === "groq") order.unshift(order.splice(1, 1)[0]);
  if (pick?.provider === "nvidia") order.unshift(order.splice(2, 1)[0]);
  if (pick) for (const k of owns.filter((x) => x.provider !== pick.provider)) { const o = await call(k.provider, k.key); if (o) return { ...o, provider: k.provider, own: true }; }
  for (const [prov, env] of order) {
    const k = env === "*nvidia" ? nvidiaKey() : Deno.env.get(env); if (!k) continue;
    const o = await call(prov, k); if (o) return { ...o, provider: prov, own: false };
  }
  throw new HttpErr(502, "KI-Dienst gerade nicht erreichbar.");
}

// Dokument (PDF/Foto) direkt an Gemini geben – für Rechnungen, Verträge, Angebote, Ticketlisten
async function llmFile(system: string, text: string, file: { mime: string; data: string }, ownIn: OwnKey | OwnKey[] | null, asJson: boolean, maxTok: number) {
  const keys: [string, boolean][] = [];
  for (const o of Array.isArray(ownIn) ? ownIn : ownIn ? [ownIn] : []) if (o.provider === "gemini") keys.push([o.key, true]);
  const pk = Deno.env.get("GEMINI_API_KEY"); if (pk) keys.push([pk, false]);
  for (const [key, isOwn] of keys) {
    for (const model of ["gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"]) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ inline_data: { mime_type: file.mime, data: file.data } }, { text }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: maxTok, ...(asJson ? { responseMimeType: "application/json" } : {}) } }) });
      if (!r.ok) { await r.body?.cancel(); continue; }
      const d = await r.json();
      const out = (d?.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join("").trim();
      if (out) return { text: out, model, tokens: d?.usageMetadata?.totalTokenCount ?? 0, provider: "gemini", own: isOwn };
    }
  }
  throw new HttpErr(502, "Dokument-Analyse gerade nicht möglich – bitte später erneut versuchen oder den Text einfügen.");
}

// Gefundene Schlüssel prüfen, verschlüsselt speichern und sofort importieren (Route „connect“ und KI-Chat)
async function connectFound(w: any, found: { secret: string; providers: string[] }[], db: SupabaseClient, label?: unknown) {
  const results: any[] = [];
  for (const f of found) {
    let provider = ""; let info: any = null; let lastErr = "Prüfung fehlgeschlagen";
    for (const p of f.providers) { try { info = await P[p].validate(f.secret); provider = p; break; } catch (e) { lastErr = e instanceof HttpErr ? e.message : lastErr; } }
    if (!info) { results.push({ ok: false, error: lastErr, hint: "…" + f.secret.slice(-4) }); continue; }
    const { data: dup } = await db.from("cc_connections").select("id").eq("owner_id", w.uid).eq("provider", provider).eq("hint", "…" + f.secret.slice(-4)).limit(1);
    if (dup?.length) {
      let sync: any = {};
      try { sync = await syncConnection(db, (await db.from("cc_connections").select("*").eq("id", dup[0].id).single()).data, w.admin); } catch (e) { sync = { error: e instanceof HttpErr ? e.message : "Import fehlgeschlagen" }; }
      results.push({ ok: true, provider, label: P[provider].label, account: info.account, duplicate: true, ...sync }); continue;
    }
    const { data: cid, error } = await db.rpc("cc_conn_store", { p_owner: w.uid, p_provider: provider, p_label: String(label ?? P[provider].label).slice(0, 80), p_account: info.account, p_secret: f.secret, p_meta: info.meta ?? {} });
    if (error) { results.push({ ok: false, provider, error: /too_many/.test(error.message) ? "Maximal 25 Verbindungen." : "Verbindung konnte nicht gespeichert werden.", hint: "…" + f.secret.slice(-4) }); continue; }
    const conn = (await db.from("cc_connections").select("*").eq("id", cid).single()).data;
    let sync: any = null;
    try { sync = await syncConnection(db, conn, w.admin); } catch (e) { sync = { error: e instanceof HttpErr ? e.message : "Import fehlgeschlagen" }; }
    results.push({ ok: true, provider, label: P[provider].label, account: info.account, ...sync });
  }
  return results;
}

// ---------------- KI: Wissen, Web-Recherche, Aktionen ----------------
const APP_GUIDE = `SO FUNKTIONIERT JOPML NEXUS (für Erklärungen):
- Verbinden: Knopf „Verbinden“/„+“ → API-Schlüssel einfügen. Erkannt werden Netlify, GitHub, Vercel, Supabase, Eventfrog, Groq, Gemini, OpenAI, NVIDIA, Anthropic. Schlüssel liegen verschlüsselt im Vault; Projekte werden sofort importiert und stündlich aktualisiert. Man kann den Schlüssel auch direkt hier im Chat schicken – dann verbinde ich ihn automatisch (der Schlüssel wird nicht angezeigt oder gespeichert, außer verschlüsselt).
- Wo gibt es Schlüssel: Netlify → User settings › Applications › Personal access tokens · GitHub → Settings › Developer settings › Fine-grained tokens (nur Lesen) · Vercel → Account Settings › Tokens · Supabase → Account › Access Tokens · Eventfrog → Veranstalter › Einstellungen › API-Keys (Organizer-Key) · Groq → console.groq.com/keys · Gemini → aistudio.google.com/apikey · OpenAI → platform.openai.com/api-keys · NVIDIA → build.nvidia.com (API Key) · Anthropic → console.anthropic.com/settings/keys.
- Websites: Menü „Websites“ oder Knopf „Live“ an einer Website: Live-Besucher, Besucherverlauf, Seiten, Herkunft, Geräte, Erreichbarkeit (alle 5 Min. geprüft), bei Netlify Deploys, Speicher, Bandbreite, Build-Minuten, Formulare, „Neu deployen“ (nur mit Git). Besucherzähler: bei Netlify „Einbauen“ (1 Klick, cookiefrei), sonst eine Code-Zeile vor </body>. Öffentliche Statusseite einschaltbar.
- Teilen: Personen-Symbol an Projekt/Website/Event → Person per E-Mail (meldet sich mit Google an) oder Gäste-Link ohne Konto; Freigabe jederzeit beendbar.
- Gast: „Als Gast ausprobieren“ – ohne Konto, 7 Tage, keine Schlüssel, 10 KI-Fragen/Tag.
- KI-Limit: 30 Fragen/Tag mit dem Plattform-Schlüssel; mit eigenem Groq/Gemini/OpenAI/NVIDIA-Schlüssel ohne Limit. Admin: Modell „Mein PC (lokale KI)“ nutzt die KI auf dem eigenen Rechner über den Agenten (CC_AI_URL), Daten bleiben auf dem Gerät.
- KI-Studio (Menü): Projekt-Assistent (Fragebogen + Rechts-Check + Aufgaben), Website-Baukasten (Event-, Link-, Benachrichtigungs-, Impressum-Seite), Marketing & Druck (QR-Codes, Visitenkarten, Plakate, T-Shirt-Designs, Social-Posts), Zusammenfassungen, KI-Einstellungen (Modell, Stil, Gedächtnis, Einfach-Modus).
- Handy-App (oben rechts): Nexus Mobil mit Push-Benachrichtigungen; Leute ohne Konto einladen.
- Event anlegen: Events › „Neues Event“ öffnet den Event-Assistenten: Fragebogen mit KI (4 Schritte, Vorlagen, live Break-even, Personal-Faustregeln, Rechts-Check, Muttizettel), Importieren (Text, WhatsApp, E-Mail, Tabelle, .ics), In einem Satz, Schnell von Hand oder Antworten eines früheren Events übernehmen. Danach baut die KI den Plan (Aufgaben mit Fristen, Ablauf, Kosten, Einnahmen, Schichten, Technik, Werbeplan) zum Abhaken.
- KI-Copilot auf jeder Event-Seite: Fehlendes ergänzen, Ablauf & Schichten, Kosten & Einnahmen, Werbeplan, Endspurt-Liste/Nachbericht, Nachricht schreiben (WhatsApp/E-Mail/Instagram), Liste einfügen, „Mit Projekt abgleichen“ (KI vergleicht Event mit Projekt, Projekt = aktueller Stand; Vorschau zum Abhaken, automatische Sicherung, Wiederherstellen). Auf Projektseiten: Nächste Schritte, Risiken, Status-Update, Ideen.
- Unter längeren Textfeldern: KI Schreiben/Verbessern/Kürzer/Korrigieren. Startseite: KI-Briefing. Aufgaben: „KI: Was zuerst?“, ✨ zerlegt in Schritte, Eingabe versteht „morgen 18 Uhr …“ und „!“ = wichtig.
- Einstellungen: Design (Hell/Dunkel, Akzentfarbe, Schriftgröße), Daten exportieren, „Alle meine Daten löschen“. Impressum/Datenschutz unten verlinkt.`;
const ADMIN_GUIDE = `ADMIN-BEREICH: Events (Aufgaben, Kosten, Gästeliste, Locations, Eventfrog-Tickets live alle 10 Min., am Event-Tag alle 2 Min.), Projekte mit Modulen und Dateien (Claude-Skill „jopml-project-integrator“), Server (Agent per „Server verbinden“), JOPML-Launcher-Steuerung, KI & Tokens, Websites, Teilen & Team, Systemprüfung, Einstellungen › Rechtliches (Impressum-Angaben).
NEU (Menü): „Aufgaben“ (#/tasks) = alle Aufgaben aus Projekten und Events an einem Ort, Monatskalender, Erinnerung 24 Std. vor Frist, „Kalender-Abo“ fürs Handy. Event-Seite: Karte „Abrechnung“ (Kosten Plan/Ist, „bezahlt“, Break-even, Verkaufsprognose), Schichtplan, Posting-Plan, Team-Kommentare, Knopf „Abendkasse“ (Barverkauf, Wechselgeld-Rechner, Gästeliste, Live-Auslastung; für Helfer per Freigabe-Link mit Recht „Abendkasse“). Freigabe-Rechte: Nur ansehen, Aufgaben abhaken, Mitarbeiten, Abendkasse. „Marketing-Links“ (#/links) = Kurzlinks je Kanal mit Klick-Statistik und QR-Code. „Sicherheit & Push“ (#/security) = Push aufs Handy (Web-Push über Nexus Mobil, optional ntfy), nächtliche Sicherung zum Herunterladen, Login-Protokoll, Alter der Schlüssel. „Geräte & Server“ (#/servers) = PC/Raspberry Pi per „Gerät verbinden“ anbinden: Live-Daten (Temperatur, Laufwerke, Programme), Dateien ansehen/laden/hinlegen (auf dem Gerät CC_FILES=1 bzw. CC_FILES_WRITE=1), „Hosting“ (#/hosting) mit Vorlagen (Website-Ordner, Minecraft, Node …), öffentlichem Link (cloudflared), festem Link (CC_TUNNEL_TOKEN), Auto-Update aus Git; eigene Befehle/Docker nur mit CC_ALLOW_COMMANDS=1 auf dem Gerät. „Handbuch“ (#/help) erklärt alles Schritt für Schritt. Dashboard: Karte „Als Nächstes wichtig“. Tägliche Übersicht kommt morgens als Benachrichtigung/Push (nicht per E-Mail).
Bei Fragen wie „Was ist als Nächstes wichtig?“ oder „Wochenbericht“: die Liste JETZT WICHTIG und die OFFENEN AUFGABEN aus dem Kontext nutzen, nach Dringlichkeit ordnen, konkrete nächste Schritte nennen.`;

const RESPONSE_FORMAT = `ANTWORTFORMAT: Antworte NUR mit einem JSON-Objekt:
{"answer": "<Antwort in Markdown, Deutsch, konkret, Schritt für Schritt wenn hilfreich>",
 "confidence": "high" | "medium" | "low",
 "needs_research": true|false,
 "learn": null | {"problem": "<allgemeine Problembeschreibung ohne persönliche Daten>", "solution": "<allgemeingültige Lösung>"},
 "remember_user": [] | ["<kurzer, dauerhafter Fakt über den Nutzer, z. B. Vorlieben, Ziele, laufende Projekte – max. 2, nur wenn neu und ausdrücklich gesagt>"],
 "actions": [ ... ]}
Regeln:
- confidence "low" + needs_research true, wenn du die Lösung nicht sicher weißt (z. B. unbekannte Fehlermeldung, aktuelle Infos, fremde Software). Dann wird automatisch im Web recherchiert.
- "learn" nur füllen, wenn du ein Problem sicher gelöst hast, das wieder vorkommen kann (keine Namen, E-Mails, Schlüssel, Beträge).
- Mögliche actions (nur wenn der Nutzer es ausdrücklich möchte): {"type":"sync"} = alle Verbindungen jetzt abrufen · {"type":"create_project","name":"…","kind":"website|repo|event|ai|database|app|other","url":"https://…","description":"…"} · {"type":"remember","problem":"…","solution":"…"} = Wissen/Notiz merken · {"type":"create_task","title":"…","due":"2026-11-20T18:00:00+01:00","note":"…","priority":1} = Aufgabe anlegen (nur Admin; due optional, priority 0–2).
- "remember_user" nur mit Dingen, die der Nutzer selbst gesagt hat und die in künftigen Gesprächen helfen (z. B. „plant Events für 16-18-Jährige in Berlin“, „mag kurze Antworten“). NIE Gesundheit, Finanzen, Ausweis-/Kontonummern, Passwörter, Schlüssel oder Daten Dritter.
- Erfinde keine Zahlen. Gib niemals Schlüssel oder Passwörter aus.`;

function parseJsonLoose(t: string): any {
  try { return JSON.parse(t); } catch { /* weiter */ }
  const m = t.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* weiter */ } }
  return null;
}

// Web-Recherche mit Google-Suche (Gemini Grounding) – liefert Antwort + Quellen
async function research(question: string, ownGemini: string | null) {
  const key = ownGemini ?? Deno.env.get("GEMINI_API_KEY");
  if (!key) return null;
  for (const model of ["gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-2.5-flash"]) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: "Recherchiere aktuell im Web und löse das Problem. Antworte auf Deutsch in Markdown: kurze Erklärung der Ursache, dann nummerierte Schritte zur Lösung. Höchstens 300 Wörter. Nur belegbare Informationen." }] },
        contents: [{ role: "user", parts: [{ text: question.slice(0, 2000) }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.2, maxOutputTokens: 2000 } }) });
    if (!r.ok) { await r.body?.cancel(); continue; }
    const d = await r.json();
    const c = d?.candidates?.[0];
    const text = (c?.content?.parts ?? []).filter((x: any) => !x.thought).map((x: any) => x.text ?? "").join("").trim();
    if (!text) continue;
    const sources = (c?.groundingMetadata?.groundingChunks ?? []).map((g: any) => ({ title: String(g.web?.title ?? "").slice(0, 120), url: String(g.web?.uri ?? "") }))
      .filter((x: any) => /^https:\/\//.test(x.url)).slice(0, 6);
    return { text, sources, model, tokens: d?.usageMetadata?.totalTokenCount ?? 0 };
  }
  return null;
}

const KINDS = ["website", "repo", "event", "ai", "database", "app", "other"];
async function runAction(w: any, a: any, db: SupabaseClient) {
  const t = String(a?.type ?? "");
  try {
    if (t === "sync") {
      if (w.guest) return { type: t, ok: false, error: "Als Gast nicht möglich." };
      const { data: conns } = await db.from("cc_connections").select("*").eq("owner_id", w.uid).limit(15);
      let ok = 0, bad = 0;
      for (const c of conns ?? []) { try { await syncConnection(db, c, w.admin); ok++; } catch { bad++; } }
      return { type: t, ok: true, text: `${ok} Verbindung(en) aktualisiert${bad ? `, ${bad} mit Fehler` : ""}` };
    }
    if (t === "create_project") {
      const name = String(a.name ?? "").trim().slice(0, 120);
      if (!name) return { type: t, ok: false, error: "Name fehlt." };
      const url = typeof a.url === "string" && /^https?:\/\/\S+$/.test(a.url) ? a.url.slice(0, 500) : null;
      const { error } = await db.from("nx_projects").insert({ owner_id: w.uid, name, kind: KINDS.includes(a.kind) ? a.kind : "other", url, description: String(a.description ?? "").slice(0, 4000), provider: "manual" });
      return error ? { type: t, ok: false, error: "Projekt konnte nicht angelegt werden." } : { type: t, ok: true, text: `Projekt „${name}“ angelegt` };
    }
    if (t === "create_task") {
      if (!w.admin) return { type: t, ok: false, error: "Nur für den Admin." };
      const title = String(a.title ?? "").trim().slice(0, 200);
      if (!title) return { type: t, ok: false, error: "Titel fehlt." };
      const due = typeof a.due === "string" && !isNaN(Date.parse(a.due)) ? new Date(a.due).toISOString() : null;
      const pid = typeof a._project === "string" && /^[0-9a-f-]{36}$/.test(a._project) ? a._project : null;
      const { error } = await db.from("cc_tasks").insert({ title, due, note: String(a.note ?? "").slice(0, 2000), priority: a.priority === 2 ? 2 : a.priority === 0 ? 0 : 1, ...(pid ? { project_id: pid } : {}) });
      return error ? { type: t, ok: false, error: "Aufgabe konnte nicht angelegt werden." } : { type: t, ok: true, text: `Aufgabe „${title}“ angelegt${due ? " (mit Frist)" : ""}` };
    }
    if (t === "remember") {
      const { data } = await db.rpc("nx_ai_learn", { p_owner: w.uid, p_problem: String(a.problem ?? ""), p_solution: String(a.solution ?? ""), p_source: "user", p_sources: [], p_helpful: 1 });
      return data ? { type: t, ok: true, text: "Gemerkt" } : { type: t, ok: false, error: "Zu kurz zum Merken." };
    }
  } catch { return { type: t, ok: false, error: "Aktion fehlgeschlagen." }; }
  return null;
}

// Zusätzlicher Kontext für den Admin (Events, Control-Center-Projekte, Websites)
async function adminContext(db: SupabaseClient, projectId?: string) {
  const [ev, pr, web, nx, tk] = await Promise.all([
    db.from("cc_events").select("name,event_date,location,status,budget,expected_guests,metadata").neq("status", "cancelled").order("event_date").limit(15),
    db.from("cc_projects").select("id,name,category,status,description").order("updated_at", { ascending: false }).limit(60),
    db.from("cc_web_sites").select("name,url,last_check,snippet_id").limit(40),
    db.rpc("_cc_next_up"), db.rpc("_cc_tasks_all")]);
  const open = (Array.isArray(tk.data) ? tk.data : []).filter((t: any) => !t.done);
  const lines = ["EVENTS:\n" + (ev.data ?? []).map((e: any) => `- ${e.name} (${e.event_date ? new Date(e.event_date).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : "ohne Datum"}, ${e.location ?? "ohne Ort"}, ${e.status})${e.metadata?.tickets ? ` · Tickets ${e.metadata.tickets.sold}${e.metadata.tickets.capacity ? `/${e.metadata.tickets.capacity}` : ""}, Umsatz ${e.metadata.tickets.revenue} €` : ""}`).join("\n"),
    "CONTROL-CENTER-PROJEKTE:\n" + (pr.data ?? []).map((p: any) => `- ${p.name} [${p.category}, ${p.status}]`).join("\n"),
    "WEBSITES:\n" + (web.data ?? []).map((s: any) => `- ${s.name} ${s.url}: ${s.last_check?.ok === false ? "NICHT ERREICHBAR" : s.last_check?.ok ? `erreichbar ${s.last_check.ms} ms` : "noch nicht geprüft"}${s.snippet_id ? "" : " (Besucherzähler nicht eingebaut)"}`).join("\n")];
  if (Array.isArray(nx.data) && nx.data.length) lines.unshift("JETZT WICHTIG:\n" + nx.data.slice(0, 15).map((x: any) => `- [${x.level}] ${x.title}${x.sub ? ` (${x.sub})` : ""}`).join("\n"));
  if (open.length) lines.push(`OFFENE AUFGABEN (${open.length}):\n` + open.slice(0, 40).map((t: any) => `- ${String(t.title).slice(0, 120)}${t.due ? ` · fällig ${new Date(t.due).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}` : ""}${t.context ? ` · ${String(t.context).slice(0, 60)}` : ""}${t.assignee ? ` · ${t.assignee}` : ""}`).join("\n"));
  if (projectId && /^[0-9a-f-]{36}$/.test(projectId)) {
    const p = (pr.data ?? []).find((x: any) => x.id === projectId);
    if (p) lines.unshift(`AKTUELLES PROJEKT: ${p.name} [${p.category}, ${p.status}]\n${String(p.description ?? "").slice(0, 3000)}`);
  }
  return lines.join("\n\n");
}

// ---------------- Fokus-Kontext: die KI ist auf ein Projekt / Event / Lernatlas spezialisiert ----------------
// b.context = { type: "project"|"event"|"atlas", id } (b.project_id = Projekt, für ältere Aufrufe).
// Zugriff: Control-Center-Daten nur für Admins, eigene Daten (nx_*) nur für den Besitzer.
const strip = (t: unknown, n = 400) => String(t ?? "").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const dt = (x: unknown) => x ? new Date(String(x)).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "ohne Datum";
function widgetText(w: any): string {
  const t = w?.title ? `${w.title}: ` : "";
  switch (w?.type) {
    case "stats": return `${t || "Kennzahlen: "}${(w.items ?? []).slice(0, 12).map((i: any) => `${i.label} ${i.value}${i.unit ?? ""}`).join(", ")}`;
    case "checklist": return `${t || "Checkliste: "}${(w.items ?? []).slice(0, 30).map((i: any) => `${i.done ? "✓" : "○"} ${strip(i.text, 120)}`).join("; ")}`;
    case "timeline": return `${t || "Termine: "}${(w.items ?? []).slice(0, 20).map((i: any) => `${i.date ?? ""} ${strip(i.title, 100)}${i.done ? " (erledigt)" : ""}`).join("; ")}`;
    case "table": return `${t || "Tabelle: "}${(w.columns ?? []).join(" | ")} — ${(w.rows ?? []).slice(0, 20).map((r: any) => (Array.isArray(r) ? r : []).map((c: any) => strip(c, 60)).join(" | ")).join(" / ")}`;
    case "markdown": return `${t}${strip(w.content, 1500)}`;
    case "progress": return `${t || "Fortschritt: "}${(w.items ?? []).map((i: any) => `${i.label} ${i.value}/${i.max}`).join(", ")}`;
    case "chart": return `${t || "Diagramm: "}${(w.labels ?? []).slice(0, 12).join(", ")} → ${(w.series ?? []).map((sr: any) => `${sr.name ?? ""}: ${(sr.values ?? []).slice(0, 12).join(", ")}`).join("; ")}${w.unit ? ` ${w.unit}` : ""}`;
    case "links": return `${t || "Links: "}${(w.items ?? []).slice(0, 10).map((i: any) => `${i.title ?? ""} ${i.url ?? ""}`).join("; ")}`;
    default: return "";
  }
}
function atlasText(c: any, full = false): string {
  const ch = Array.isArray(c?.chapters) ? c.chapters : [];
  const pr = c?.progress ?? {};
  const ST: Record<string, string> = { ok: "sitzt", warn: "unsicher", chk: "prüfen", off: "noch nicht im Unterricht" };
  return [`Lernatlas „${c?.thema ?? ""}“ (${[c?.fach, c?.kurs, c?.klasse ? `Klasse ${c.klasse}` : "", c?.halbjahr].filter(Boolean).join(", ")})${c?.lead ? `: ${strip(c.lead, 300)}` : ""}`,
    ...(c?.exam?.parts ?? []).map((p: any) => `Klausur ${p.label ?? p.teil}: ${strip(p.text, 300)}`),
    ...ch.map((k: any, i: number) => `Kapitel ${k.nr ?? i + 1}: ${k.title}${k.teil ? ` [Teil ${k.teil}]` : ""}${k.done === false ? " (kommt noch)" : ""}${pr[k.id] ? ` – Stand: ${ST[pr[k.id]] ?? pr[k.id]}` : ""}` +
      (k.kurz?.length ? `\n  Kurz: ${k.kurz.map((x: any) => strip(x, 160)).join(" · ")}` : "") + (full ? `\n  Inhalt: ${strip(k.html, 2500)}` : ""))].join("\n");
}
async function focusContext(db: SupabaseClient, w: any, b: any): Promise<{ label: string; name: string; text: string } | null> {
  const c = b.context && typeof b.context === "object" ? b.context : (b.project_id ? { type: "project", id: b.project_id } : null);
  const id = String(c?.id ?? "");
  if (!c || !/^[0-9a-f-]{36}$/.test(id)) return null;
  const L: string[] = [];
  if (c.type === "project") {
    if (w.admin) {
      const { data: p } = await db.from("cc_projects").select("id,name,slug,category,status,project_type,tags,description,metadata,updated_at").eq("id", id).maybeSingle();
      if (p) {
        const [mods, tasks, files, acts, evs] = await Promise.all([
          db.from("cc_modules").select("name,module_type,config,enabled").eq("project_id", id).order("position"),
          db.from("cc_tasks").select("title,due,done,status,note,assignee").eq("project_id", id).order("done").order("due", { ascending: true, nullsFirst: false }).limit(60),
          db.from("cc_files").select("rel_path,file_size,category,ai_summary").eq("project_id", id).eq("is_current", true).order("uploaded_at", { ascending: false }).limit(80),
          db.from("cc_activities").select("kind,description,created_at").eq("project_id", id).order("created_at", { ascending: false }).limit(12),
          db.from("cc_events").select("id,name,event_date,location,status,expected_guests,budget,metadata").eq("project_id", id).order("event_date").limit(5)]);
        const md = p.metadata ?? {};
        L.push(`PROJEKT: ${p.name} (Kategorie ${p.category}, Status ${p.status}${p.tags?.length ? `, Tags ${p.tags.join(", ")}` : ""}, zuletzt geändert ${dt(p.updated_at)})`,
          p.description ? `Beschreibung: ${strip(p.description, 3000)}` : "",
          [md.url ? `URL ${md.url}` : "", md.local_path ? `lokaler Ordner ${md.local_path}` : "", md.language ? `Sprache ${md.language}` : "", md.files ? `${md.files} Dateien` : "", md.chat_topic ? `Chat-Thema ${md.chat_topic}` : ""].filter(Boolean).join(" · "));
        for (const m of mods.data ?? []) {
          const cf = m.config ?? {};
          let t = "";
          if (m.module_type === "dashboard") t = (cf.widgets ?? []).map(widgetText).filter(Boolean).join("\n  ");
          else if (m.module_type === "notes") t = strip(cf.text, 3000);
          else if (m.module_type === "links") t = (cf.items ?? []).slice(0, 15).map((i: any) => `${i.title ?? ""} ${i.url ?? ""}`).join("; ");
          else if (m.module_type === "metrics") t = (cf.items ?? []).map((i: any) => `${i.label}: ${i.value}`).join(", ");
          else if (m.module_type === "lernatlas") t = atlasText(cf, (mods.data ?? []).length <= 2);
          else t = strip(JSON.stringify(cf), 300);
          L.push(`MODUL „${m.name}“ (${m.module_type}${m.enabled === false ? ", aus" : ""}):\n  ${t || "leer"}`);
        }
        const open = (tasks.data ?? []).filter((x: any) => !x.done);
        if ((tasks.data ?? []).length) L.push(`AUFGABEN DES PROJEKTS (${open.length} offen):\n` + (tasks.data ?? []).slice(0, 40).map((x: any) => `- ${x.done ? "✓" : x.status === "doing" ? "▶ in Bearbeitung:" : "○"} ${strip(x.title, 140)}${x.due ? ` · fällig ${dt(x.due)}` : ""}${x.assignee ? ` · ${x.assignee}` : ""}`).join("\n"));
        if ((files.data ?? []).length) L.push(`DATEIEN (${files.data!.length}${files.data!.length === 80 ? "+" : ""}):\n` + files.data!.map((f: any) => `- ${f.rel_path}${f.ai_summary ? ` – ${strip(f.ai_summary, 160)}` : ""}`).join("\n"));
        for (const e of evs.data ?? []) {
          const { data: it } = await db.from("cc_event_items").select("kind,title,done,amount,actual,at,status").eq("event_id", e.id).limit(300);
          L.push(eventText(e, it ?? [], e.metadata?.calc));
        }
        if ((acts.data ?? []).length) L.push("LETZTE AKTIVITÄTEN:\n" + acts.data!.map((a: any) => `- ${dt(a.created_at)} ${strip(a.description, 160)}`).join("\n"));
        return { label: "Projekt", name: p.name, text: L.filter(Boolean).join("\n\n") };
      }
    }
    const { data: p } = await db.from("nx_projects").select("id,name,kind,provider,url,status,description,metadata,updated_at").eq("id", id).eq("owner_id", w.uid).maybeSingle();
    if (!p) return null;
    const { data: evs } = await db.from("nx_events").select("id,name,event_date,location,status,capacity,budget,tickets,calc").eq("nx_project_id", id).eq("owner_id", w.uid).limit(5);
    L.push(`PROJEKT: ${p.name} (${p.kind}/${p.provider}, Status ${p.status}${p.url ? `, ${p.url}` : ""}, zuletzt ${dt(p.updated_at)})`, p.description ? `Beschreibung: ${strip(p.description, 3000)}` : "",
      p.metadata && Object.keys(p.metadata).length ? `Daten: ${strip(JSON.stringify(p.metadata), 3000)}` : "");
    for (const e of evs ?? []) { const { data: it } = await db.from("nx_event_items").select("kind,title,done,amount,actual,at,status").eq("event_id", e.id).eq("owner_id", w.uid).limit(300); L.push(eventText(e, it ?? [], e.calc)); }
    return { label: "Projekt", name: p.name, text: L.filter(Boolean).join("\n\n") };
  }
  if (c.type === "event") {
    const e = w.admin ? (await db.from("cc_events").select("id,name,description,event_date,location,status,expected_guests,budget,metadata,project_id").eq("id", id).maybeSingle()).data : null;
    if (e) { const { data: it } = await db.from("cc_event_items").select("kind,title,done,amount,actual,at,status,note,assignee").eq("event_id", id).limit(400); return { label: "Event", name: e.name, text: eventText(e, it ?? [], e.metadata?.calc, e.metadata?.details) }; }
    const { data: u } = await db.from("nx_events").select("id,name,description,event_date,location,status,capacity,budget,tickets,calc").eq("id", id).eq("owner_id", w.uid).maybeSingle();
    if (!u) return null;
    const { data: it } = await db.from("nx_event_items").select("kind,title,done,amount,actual,at,status,note,assignee").eq("event_id", id).eq("owner_id", w.uid).limit(400);
    return { label: "Event", name: u.name, text: eventText(u, it ?? [], u.calc) };
  }
  if (c.type === "atlas" && w.admin) {
    const { data: m } = await db.from("cc_modules").select("name,config").eq("id", id).eq("module_type", "lernatlas").maybeSingle();
    if (!m) return null;
    return { label: "Lernatlas", name: `${m.config?.fach ?? ""} › ${m.config?.thema ?? m.name}`, text: atlasText(m.config, true).slice(0, 30000) };
  }
  return null;
}
function eventText(e: any, items: any[], calc?: any, details?: any): string {
  const by = (k: string) => items.filter((i) => i.kind === k);
  const t = e.metadata?.tickets ?? e.tickets ?? {};
  const lines = [`EVENT: ${e.name} · ${dt(e.event_date)} · ${e.location ?? "ohne Ort"} · Status ${e.status}${e.expected_guests || e.capacity ? ` · ${e.expected_guests ?? e.capacity} Gäste geplant` : ""}${e.budget ? ` · Budget ${e.budget} €` : ""}`,
    e.description ? `Beschreibung: ${strip(e.description, 1500)}` : "",
    t.sold !== undefined ? `Tickets: ${t.sold} verkauft${t.capacity ? ` von ${t.capacity}` : ""}${t.revenue !== undefined ? `, Umsatz ${t.revenue} €` : ""}` : "",
    calc ? `Kalkulation: ${strip(JSON.stringify({ guests: calc.guests, guestsMin: calc.guestsMin, guestsMax: calc.guestsMax, location: calc.location, tickets: calc.tickets, bar: calc.bar, wardrobe: calc.wardrobe, costs: calc.costs, extra: calc.extra, live: calc.live }), 3500)}` : "",
    details ? `Steckbrief: ${strip(JSON.stringify(details), 2000)}` : ""];
  const sec = (k: string, title: string, f: (i: any) => string) => { const a = by(k); if (a.length) lines.push(`${title} (${a.length}):\n` + a.slice(0, 50).map(f).join("\n")); };
  sec("task", "AUFGABEN", (i) => `- ${i.done ? "✓" : i.status === "doing" ? "▶" : "○"} ${strip(i.title, 140)}${i.at ? ` · bis ${dt(i.at)}` : ""}${i.assignee ? ` · ${i.assignee}` : ""}`);
  sec("tech", "TECHNIK", (i) => `- ${i.done ? "✓" : "○"} ${strip(i.title, 120)}${i.status ? ` (${i.status})` : ""}`);
  sec("cost", "KOSTEN", (i) => `- ${strip(i.title, 100)}: ${i.actual ?? i.amount ?? "?"} €${i.actual !== null && i.actual !== undefined ? " (Rechnung)" : ""}`);
  sec("income", "EINNAHMEN", (i) => `- ${strip(i.title, 100)}: ${i.amount ?? "?"} €`);
  sec("schedule", "ABLAUF", (i) => `- ${i.at ? dt(i.at) : ""} ${strip(i.title, 120)}`);
  sec("shift", "SCHICHTEN", (i) => `- ${strip(i.title, 120)}${i.assignee ? ` · ${i.assignee}` : ""}`);
  sec("post", "POSTING-PLAN", (i) => `- ${i.done ? "✓" : "○"} ${i.at ? dt(i.at) : ""} ${strip(i.title, 120)}`);
  sec("location", "LOCATION", (i) => `- ${strip(i.title, 140)}${i.status ? ` (${i.status})` : ""}`);
  lines.push(`Gäste/Gästeliste: ${by("guest").length} Einträge`);
  return lines.filter(Boolean).join("\n");
}

// Kontext für normale Konten: eigene Events (mit offenen Punkten) und offene Aufgaben – damit die KI das ganze Projekt kennt
async function userContext(db: SupabaseClient, uid: string) {
  try {
    const [{ data: evs }, { data: tasks }, { data: items }] = await Promise.all([
      db.from("nx_events").select("id,name,event_date,location,status,capacity,budget,tickets").eq("owner_id", uid).neq("status", "cancelled").order("event_date").limit(15),
      db.from("nx_tasks").select("title,due,done").eq("owner_id", uid).eq("done", false).order("due", { ascending: true, nullsFirst: false }).limit(30),
      db.from("nx_event_items").select("event_id,kind,title,done,amount").eq("owner_id", uid).limit(400)]);
    const byEv = new Map<string, any[]>();
    for (const i of items ?? []) { const a = byEv.get(i.event_id) ?? []; a.push(i); byEv.set(i.event_id, a); }
    return ["MEINE EVENTS:\n" + ((evs ?? []).map((e: any) => { const it = byEv.get(e.id) ?? []; const open = it.filter((x) => x.kind === "task" && !x.done);
        const cost = it.filter((x) => x.kind === "cost").reduce((a, x) => a + (Number(x.amount) || 0), 0);
        return `- ${e.name} (${e.event_date ? new Date(e.event_date).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : "ohne Datum"}, ${e.location || "ohne Ort"}, ${e.status})${e.capacity ? ` · ${e.capacity} Gäste` : ""}${cost ? ` · Kosten ${cost} €` : ""}${e.tickets?.sold !== undefined ? ` · Tickets ${e.tickets.sold}` : ""}${open.length ? `\n  offen: ${open.slice(0, 8).map((x) => x.title).join("; ")}` : ""}`; }).join("\n") || "keine"),
      "OFFENE AUFGABEN:\n" + ((tasks ?? []).map((t: any) => `- ${t.title}${t.due ? ` (fällig ${new Date(t.due).toLocaleDateString("de-DE")})` : ""}`).join("\n") || "keine")].join("\n\n");
  } catch { return ""; }
}

// ---------------- KI-Einstellungen & persönliches Gedächtnis ----------------
const TONE: Record<string, string> = {
  normal: "",
  kurz: "\n\nSTIL: Antworte so kurz wie möglich (höchstens 5 Sätze oder eine knappe Liste).",
  ausfuehrlich: "\n\nSTIL: Antworte ausführlich mit Begründung und Beispielen.",
  einfach: "\n\nSTIL: Erkläre in einfacher Sprache, ohne Fachwörter, kurze Sätze, Schritt für Schritt.",
};
async function aiPrefs(db: SupabaseClient, uid: string) {
  try { const { data } = await db.from("nx_ai_prefs").select("model,tone,learn").eq("owner_id", uid).maybeSingle(); return { model: "auto", tone: "normal", learn: true, ...(data ?? {}) }; }
  catch { return { model: "auto", tone: "normal", learn: true }; }
}
async function aiFacts(db: SupabaseClient, uid: string): Promise<string[]> {
  try { const { data } = await db.from("nx_ai_facts").select("fact").eq("owner_id", uid).order("created_at", { ascending: false }).limit(40); return (data ?? []).map((x: any) => x.fact); }
  catch { return []; }
}
const SENSITIVE = /(passwort|password|iban|kreditkart|ausweis|steuer-?id|krank|diagnos|therapie|schulden|gehalt|sk-|ghp_|nfp_|AIza|gsk_)/i;
async function learnFacts(db: SupabaseClient, uid: string, list: unknown[], source: string) {
  const out: string[] = [];
  for (const f of list.slice(0, 3)) {
    const t = String(f ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (t.length < 6 || SENSITIVE.test(t) || extract(t, false).length) continue;
    const { error } = await db.from("nx_ai_facts").insert({ owner_id: uid, fact: t, source });
    if (!error) out.push(t);
  }
  return out;
}

// ---------------- Routen ----------------
type Who = { uid: string; email: string; admin: boolean } | { cron: true };

const routes: Record<string, (w: any, b: any, db: SupabaseClient) => Promise<unknown>> = {
  // Text oder Schlüssel einfügen → Dienst erkennen und prüfen (nichts wird gespeichert)
  async detect(w, b) {
    const text = String(b.text ?? "").slice(0, 4000);
    const found = extract(text);
    if (!found.length) return { found: [], hint: "Kein bekannter Schlüssel erkannt. Unterstützt: Netlify (nfp_…), GitHub (ghp_/github_pat_…), Vercel, Supabase (sbp_…), Eventfrog (Organizer-Key), Groq (gsk_…), Gemini (AIza…), OpenAI (sk-…), NVIDIA (nvapi-…), Anthropic (sk-ant-…)." };
    const out = [];
    for (const f of found) {
      let ok: any = null; let provider = f.providers[0]; let error: string | null = null;
      for (const p of f.providers) { try { ok = await P[p].validate(f.secret); provider = p; error = null; break; } catch (e) { error = e instanceof HttpErr ? e.message : "Prüfung fehlgeschlagen"; } }
      out.push({ provider, label: P[provider].label, kind: P[provider].kind, valid: !!ok, account: ok?.account ?? null, error, hint: "…" + f.secret.slice(-4) });
    }
    return { found: out };
  },

  // Verbinden: erkennt, prüft, speichert verschlüsselt und importiert sofort
  async connect(w, b, db) {
    const text = String(b.text ?? "").slice(0, 4000);
    const found = b.provider && P[b.provider] ? [{ secret: text.trim(), providers: [b.provider] }] : extract(text);
    if (!found.length) throw new HttpErr(400, "Kein Schlüssel erkannt.");
    return { results: await connectFound(w, found, db, b.label) };
  },

  async sync(w, b, db) {
    let q = db.from("cc_connections").select("*").eq("owner_id", w.uid);
    if (b.connection_id) q = q.eq("id", String(b.connection_id));
    const { data: conns } = await q;
    const out = [];
    for (const c of conns ?? []) { try { out.push(await syncConnection(db, c, w.admin)); } catch (e) { out.push({ connection_id: c.id, provider: c.provider, error: e instanceof HttpErr ? e.message : "Fehler" }); } }
    return { results: out };
  },

  async providers() {
    return { providers: Object.entries(P).map(([k, p]) => ({ id: k, label: p.label, kind: p.kind, ai: !!p.ai, pattern: p.detect ? String(p.detect.source).slice(0, 40) : null })) };
  },

  // KI-Assistent: eigenes Wissen + Web-Recherche bei Unbekanntem + Aktionen; Schlüssel im Text werden automatisch verbunden
  async ai(w, b, db) {
    let q = String(b.question ?? "").trim().slice(0, 3000);
    if (!q) throw new HttpErr(400, "Frage fehlt.");
    const actions: any[] = [];
    const found = extract(q);
    for (const f of found) q = q.split(f.secret).join(`[Schlüssel …${f.secret.slice(-4)}]`);
    if (found.length) {
      if (w.guest) actions.push({ type: "connect", ok: false, error: "Als Gast können keine Schlüssel gespeichert werden – bitte mit Google anmelden." });
      else for (const r of await connectFound(w, found, db)) actions.push({ type: "connect", ...r });
    }
    const rest = q.replace(/\[Schlüssel …[^\]]{4}\]/g, "").trim();
    const redacted = found.length ? q : undefined;
    if (found.length && rest.length < 25) {
      const lines = actions.map((a) => a.ok ? `✅ **${a.label}** verbunden (${a.account})${a.duplicate ? " – war schon verbunden, aktualisiert" : ""}${a.items !== undefined ? ` · ${a.items} Einträge importiert` : ""}${a.error ? ` · Import: ${a.error}` : ""}` : `❌ Nicht verbunden ${a.hint ?? ""}: ${a.error}`);
      return { answer: `${lines.join("\n")}\n\n${actions.some((a) => a.ok) ? "Die Projekte erscheinen jetzt in deiner Übersicht und werden stündlich aktualisiert. Den Schlüssel habe ich verschlüsselt gespeichert und aus dem Chat entfernt." : "Prüfe, ob der Schlüssel vollständig ist und Leserechte hat."}`,
        actions, question_redacted: redacted, provider: "nexus", model: "Verbinden-Assistent", own_key: false, remaining: null, sources: [], researched: false, learned: false };
    }
    const { data: conns } = await db.from("cc_connections").select("id,provider,label,account,status,last_sync,last_error").eq("owner_id", w.uid);
    const aiConn = (conns ?? []).find((c: any) => ["groq", "gemini", "openai", "nvidia"].includes(c.provider) && c.status !== "error");
    const own = aiConn ? await ownKeys(db, conns) : null;
    const today = new Date().toISOString().slice(0, 10);
    const { data: use } = await db.from("nx_ai_usage").select("requests,tokens").eq("owner_id", w.uid).eq("day", today).maybeSingle();
    const lim = w.guest ? AI_GUEST : AI_DAILY;
    if (!own && !w.admin && (use?.requests ?? 0) >= lim) throw new HttpErr(429, w.guest ? `Gast-Limit von ${AI_GUEST} KI-Fragen pro Tag erreicht. Mit Google anmelden für mehr.` : `Tageslimit von ${AI_DAILY} KI-Fragen erreicht. Mit eigenem KI-Schlüssel (Groq, Gemini oder OpenAI) unter „Verbinden“ – oder einfach hier in den Chat einfügen – gibt es kein Limit.`);
    const [{ data: projects }, { data: memory }, adminCtx, prefs, facts, focus] = await Promise.all([
      db.from("nx_projects").select("name,kind,provider,url,status,description,metadata,updated_at").eq("owner_id", w.uid).order("updated_at", { ascending: false }).limit(150),
      db.rpc("nx_ai_recall", { p_owner: w.uid, p_query: rest || q, p_limit: 6 }),
      w.admin ? adminContext(db) : userContext(db, w.uid),
      aiPrefs(db, w.uid), aiFacts(db, w.uid), focusContext(db, w, b).catch(() => null)]);
    const mem: any[] = Array.isArray(memory) ? memory : [];
    const ctx = [`Heute: ${new Date().toLocaleString("de-DE", { timeZone: "Europe/Berlin" })}${w.guest ? " · Nutzer ist GAST (keine Verbindungen möglich)" : ""}`,
      "VERBINDUNGEN:\n" + ((conns ?? []).map((c: any) => `- ${c.label} (${c.provider}, ${c.account}): ${c.status}${c.last_error ? ` – ${c.last_error}` : ""}, zuletzt ${c.last_sync ?? "nie"}`).join("\n") || "keine"),
      "PROJEKTE:\n" + ((projects ?? []).map((p: any) => `- ${p.name} [${p.kind}/${p.provider}, ${p.status}]${p.url ? ` ${p.url}` : ""}: ${String(p.description).slice(0, 200)}${p.metadata?.tickets ? ` · Tickets ${p.metadata.tickets.sold}, Umsatz ${p.metadata.tickets.revenue} €` : ""}${p.metadata?.deploy_state ? ` · Deploy ${p.metadata.deploy_state}` : ""}`).join("\n") || "keine"),
      adminCtx,
      actions.length ? "IN DIESER NACHRICHT BEREITS ERLEDIGT:\n" + actions.map((a) => `- Verbinden ${a.label ?? ""}: ${a.ok ? "ok" : a.error}`).join("\n") : ""].filter(Boolean).join("\n\n");
    const hist = (Array.isArray(b.history) ? b.history : []).slice(-10).filter((m: any) => (m?.role === "user" || m?.role === "assistant") && typeof m?.text === "string").map((m: any) => ({ role: m.role, text: m.text.slice(0, 3000) }));
    const focusIntro = focus ? `Du bist der KI-Assistent für das ${focus.label} „${focus.name}“ im JOPML Nexus. Der Nutzer hat dich im Menü dieses ${focus.label === "Event" ? "Events" : focus.label === "Lernatlas" ? "Lernatlas" : "Projekts"} geöffnet: Beziehe jede Frage auf „${focus.name}“, außer er fragt ausdrücklich nach etwas anderem. Fragt er, wo du bist oder worum es geht, nenne „${focus.name}“ (${focus.label}) und fasse kurz zusammen. Nutze die Daten unter FOKUS (Module, Aufgaben, Dateien, Termine, Kalkulation) mit genauen Zahlen; was dort nicht steht, weißt du nicht – dann sag das und schlag vor, wo man es einträgt.${focus.label === "Lernatlas" ? " Erkläre wie ein geduldiger Nachhilfelehrer auf dem Niveau des Kurses, Schritt für Schritt, mit Beispielen aus den Kapiteln; stelle bei Bedarf Übungsaufgaben und verrate Lösungen erst auf Nachfrage." : ""}\n\n` : "";
    const system = focusIntro + "Du bist der KI-Assistent im JOPML Nexus und hilfst bei allem: Fragen zur App, Probleme mit Websites/Deploys/APIs/Events, Planung und allgemeine Fragen. Antworte in der Sprache der Frage. Nutze den Kontext und das gelernte Wissen; erfinde nichts.\n\n" +
      APP_GUIDE + (w.admin ? "\n" + ADMIN_GUIDE : "") +
      (TONE[prefs.tone] ?? "") + (facts.length ? "\n\nÜBER DEN NUTZER (selbst gesagt, nutze es, wo es die Antwort verbessert):\n" + facts.map((f: string) => `- ${f}`).join("\n") : "") +
      (mem.length ? "\n\nGELERNTES WISSEN (früher gelöst – bevorzugt verwenden):\n" + mem.map((m: any, i: number) => `[${i + 1}] Problem: ${m.problem}\nLösung: ${String(m.solution).slice(0, 1500)}`).join("\n\n") : "") +
      (focus ? `\n\nFOKUS – ${focus.label.toUpperCase()} „${focus.name}“ (wichtigster Kontext):\n${focus.text.slice(0, 32000)}` : "") +
      "\n\nKONTEXT:\n" + ctx.slice(0, focus ? 12000 : 40000) + "\n\n" + RESPONSE_FORMAT;
    let choice = String(b.model && b.model !== "auto" ? b.model : prefs.model ?? "auto");
    const auto = autoModel(rest || q, { historyLen: hist.length });
    if (choice === "auto") choice = auto.id;
    const out = await llm(system + (auto.legal ? LEGAL_HINT : ""), [...hist, { role: "user", text: q }], own, true, choice, 2000, w.admin === true);
    const pj = parseJsonLoose(out.text) ?? {};
    let remembered: string[] = [];
    if (prefs.learn && !w.guest && Array.isArray(pj.remember_user)) remembered = await learnFacts(db, w.uid, pj.remember_user, "chat");
    let answer = typeof pj.answer === "string" && pj.answer.trim() ? pj.answer.trim() : out.text;
    let sources: any[] = [], researched = false, learned = false, tokens = out.tokens || 0, requests = out.own ? 0 : 1;
    const wantResearch = b.research === true || (out.provider !== "local" && (pj.needs_research === true || pj.confidence === "low"));
    if (wantResearch) {
      const ownGem = own?.find((o) => o.provider === "gemini")?.key ?? null;
      const rr = await research(`${rest || q}${b.research === true && b.previous_answer ? `\n\n(Die bisherige Antwort hat nicht geholfen: ${String(b.previous_answer).slice(0, 600)})` : ""}`, ownGem);
      if (rr) {
        answer = rr.text; sources = rr.sources; researched = true; tokens += rr.tokens || 0; if (!ownGem) requests++;
        const { data: mid } = await db.rpc("nx_ai_learn", { p_owner: w.uid, p_problem: String(pj.learn?.problem ?? rest ?? q).slice(0, 500), p_solution: rr.text, p_source: "web", p_sources: sources, p_helpful: 0 });
        learned = !!mid;
      }
    } else if (pj.learn?.problem && pj.learn?.solution && pj.confidence === "high") {
      const { data: mid } = await db.rpc("nx_ai_learn", { p_owner: w.uid, p_problem: String(pj.learn.problem), p_solution: String(pj.learn.solution), p_source: "ai", p_sources: [], p_helpful: 0 });
      learned = !!mid;
    }
    for (const a of (Array.isArray(pj.actions) ? pj.actions : []).slice(0, 3)) { const r = await runAction(w, { ...a, _project: focus && (b.context?.type ?? "project") === "project" ? String(b.context?.id ?? b.project_id) : null }, db); if (r) actions.push(r); }
    if (requests) await db.from("nx_ai_usage").upsert({ owner_id: w.uid, day: today, requests: (use?.requests ?? 0) + requests, tokens: (use?.tokens ?? 0) + tokens }, { onConflict: "owner_id,day" });
    return { focus: focus ? { label: focus.label, name: focus.name } : null, answer, provider: out.provider, auto: (b.model && b.model !== "auto") || (prefs.model && prefs.model !== "auto") ? null : auto.reason, legal: auto.legal, model: researched ? `${out.model} + Websuche` : out.model, own_key: out.own, sources, researched, learned, memory_used: mem.length, remembered,
      confidence: pj.confidence ?? null, actions, question_redacted: redacted,
      remaining: out.own || w.admin ? null : Math.max(0, lim - (use?.requests ?? 0) - requests) };
  },

  // Rückmeldung: „hat geholfen“ → als bestätigte Lösung lernen
  async ai_feedback(w, b, db) {
    const qx = String(b.question ?? "").trim(), ax = String(b.answer ?? "").trim();
    if (extract(qx, false).length || extract(ax, false).length) return { ok: false };
    if (b.helpful !== true || qx.length < 3 || ax.length < 3) return { ok: true };
    const { data } = await db.rpc("nx_ai_learn", { p_owner: w.uid, p_problem: qx.slice(0, 500), p_solution: ax.slice(0, 6000), p_source: "feedback", p_sources: Array.isArray(b.sources) ? b.sources.slice(0, 6) : [], p_helpful: 1 });
    return { ok: true, learned: !!data };
  },

  // Welche KI-Modelle stehen zur Wahl (Plattform + eigene Schlüssel)
  async models(w, _b, db) {
    const { data: conns } = await db.from("cc_connections").select("provider,status").eq("owner_id", w.uid);
    const own = new Set((conns ?? []).filter((c: any) => c.status !== "error").map((c: any) => c.provider));
    const plat = new Set([Deno.env.get("GEMINI_API_KEY") ? "gemini" : "", Deno.env.get("GROQ_API_KEY") ? "groq" : "", nvidiaKey() ? "nvidia" : ""].filter(Boolean));
    const prefs = await aiPrefs(db, w.uid);
    const loc = w.admin ? await localServer() : null;
    return { current: prefs, models: [{ id: "auto", label: "Automatisch", note: "das schnellste verfügbare Modell", available: true },
      ...MODELS.filter((m) => m.provider !== "local" || w.admin).map((m) => m.provider === "local"
        ? { id: m.id, label: m.label, note: loc ? `${loc.name}${loc.models[0] ? ` · ${loc.models[0]}` : ""} – nur für dich, Daten bleiben bei dir` : "Gerät offline oder keine KI eingerichtet (Agent mit CC_AI_URL starten)", own: true, available: !!loc, local: true }
        : { id: m.id, label: m.label, note: m.note, own: own.has(m.provider),
        available: own.has(m.provider) || (plat.has(m.provider) && m.model !== "gemini-2.5-pro") })] };
  },

  // Allgemeine KI-Erzeugung für Werkzeuge (Website-Baukasten, Marketing, Projekt-Bogen, Zusammenfassungen)
  // Zählt wie eine KI-Frage; liefert Text oder JSON. Kontext: Projekte des Nutzers (optional).
  async gen(w, b, db) {
    const task = String(b.task ?? "").slice(0, 40);
    const instr = String(b.instructions ?? "").slice(0, 6000);
    const input = redactKeys(String(b.input ?? "").slice(0, 20000));
    if (!instr || !input) throw new HttpErr(400, "Auftrag fehlt.");
    const file = b.file && typeof b.file === "object" ? { mime: String(b.file.mime ?? ""), data: String(b.file.data ?? "") } : null;
    if (file) {
      if (!/^(application\/pdf|image\/(png|jpeg|webp|heic|heif))$/.test(file.mime)) throw new HttpErr(400, "Nur PDF oder Bilder (JPG, PNG, WebP) werden analysiert.");
      if (!file.data || file.data.length > 9_000_000 || !/^[A-Za-z0-9+/=]+$/.test(file.data.slice(0, 200))) throw new HttpErr(413, "Datei zu groß oder ungültig (max. ca. 6 MB).");
    }
    const { data: conns } = await db.from("cc_connections").select("id,provider,status").eq("owner_id", w.uid);
    const aiConn = (conns ?? []).find((c: any) => ["groq", "gemini", "openai", "nvidia"].includes(c.provider) && c.status !== "error");
    const own = aiConn ? await ownKeys(db, conns) : null;
    const today = new Date().toISOString().slice(0, 10);
    const { data: use } = await db.from("nx_ai_usage").select("requests,tokens").eq("owner_id", w.uid).eq("day", today).maybeSingle();
    const lim = w.guest ? AI_GUEST : AI_DAILY;
    if (!own && !w.admin && (use?.requests ?? 0) >= lim) throw new HttpErr(429, `Tageslimit von ${lim} KI-Anfragen erreicht. Mit eigenem KI-Schlüssel gibt es kein Limit.`);
    const [prefs, facts] = await Promise.all([aiPrefs(db, w.uid), aiFacts(db, w.uid)]);
    let ctx = "";
    if (b.with_context === true) {
      const { data: projects } = await db.from("nx_projects").select("name,kind,url,status,description").eq("owner_id", w.uid).order("updated_at", { ascending: false }).limit(40);
      ctx = "\n\nPROJEKTE DES NUTZERS:\n" + (projects ?? []).map((p: any) => `- ${p.name} [${p.kind}, ${p.status}]${p.url ? ` ${p.url}` : ""}: ${String(p.description ?? "").slice(0, 160)}`).join("\n");
      if (w.admin) ctx += "\n\n" + (await adminContext(db, b.project_id)).slice(0, 12000);
      const fc = await focusContext(db, w, b).catch(() => null);
      if (fc) ctx += `\n\nFOKUS – ${fc.label} „${fc.name}“:\n${fc.text.slice(0, 20000)}`;
    }
    const system = `Du bist ein Werkzeug im JOPML Nexus (Aufgabe: ${task || "allgemein"}). Antworte auf Deutsch. Erfinde keine Fakten, Zahlen oder Rechtsnormen; wenn du unsicher bist, sag es.` +
      (TONE[prefs.tone] ?? "") + (facts.length ? "\n\nÜBER DEN NUTZER:\n" + facts.slice(0, 20).map((f) => `- ${f}`).join("\n") : "") + ctx + "\n\nAUFTRAG:\n" + instr;
    const mt = Math.min(6000, Math.max(500, Number(b.max_tokens) || 2000));
    const out = file ? await llmFile(system, input, file, own, b.json === true, mt)
      : await llm(system, [{ role: "user", text: input }], own, b.json === true, (() => { const c = String(b.model && b.model !== "auto" ? b.model : prefs.model ?? "auto"); return c === "auto" ? autoModel(`${task} ${instr} ${input}`.slice(0, 4000)).id : c; })(), mt, w.admin === true);
    if (!out.own) await db.from("nx_ai_usage").upsert({ owner_id: w.uid, day: today, requests: (use?.requests ?? 0) + 1, tokens: (use?.tokens ?? 0) + (out.tokens || 0) }, { onConflict: "owner_id,day" });
    return { text: out.text, json: b.json === true ? parseJsonLoose(out.text) : null, model: out.model, provider: out.provider, own_key: out.own,
      remaining: out.own || w.admin ? null : Math.max(0, lim - (use?.requests ?? 0) - 1) };
  },

  async usage(w, _b, db) {
    const today = new Date().toISOString().slice(0, 10);
    const { data } = await db.from("nx_ai_usage").select("requests").eq("owner_id", w.uid).eq("day", today).maybeSingle();
    return { requests_today: data?.requests ?? 0, limit: w.admin ? null : w.guest ? AI_GUEST : AI_DAILY, guest: !!w.guest };
  },

  // Stündlich (pg_cron): alle aktiven Verbindungen, die älter als 50 Minuten sind
  async cron(_w, _b, db) {
    const { data: conns } = await db.from("cc_connections").select("*").eq("auto_sync", true).neq("status", "paused")
      .or(`last_sync.is.null,last_sync.lt.${new Date(Date.now() - 50 * 60_000).toISOString()}`).order("last_sync", { ascending: true, nullsFirst: true }).limit(40);
    const admins = new Set(((await db.from("jopml_admins").select("user_id")).data ?? []).map((r: any) => r.user_id));
    let ok = 0, failed = 0;
    for (const c of conns ?? []) { try { await syncConnection(db, c, admins.has(c.owner_id)); ok++; } catch { failed++; } }
    return { synced: ok, failed };
  },
};

async function sha256Hex(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Nur POST." }, 405);
  const route = new URL(req.url).pathname.replace(/^.*?\/nx-api\/?/, "").replace(/\/$/, "");
  const handler = routes[route];
  if (!handler) return json({ error: `Unbekannter Endpunkt: ${route || "/"}` }, 404);
  try {
    if (Number(req.headers.get("content-length") ?? 0) > (route === "gen" ? 9_500_000 : 200_000)) throw new HttpErr(413, "Anfrage zu groß.");
    const db = createClient(URL_, SERVICE, { auth: { persistSession: false } });
    let body: any = {};
    try { body = await req.json(); } catch { /* leer */ }
    let who: Who;
    const key = req.headers.get("x-cc-key");
    if (key) {
      if (route !== "cron" || !/^cck_[0-9a-f]{48}$/.test(key)) throw new HttpErr(401, "Nicht erlaubt.");
      const { data } = await db.rpc("cc_key_auth", { p_hash: await sha256Hex(key), p_limit: 60 });
      if (!data || data.limited || !(data.scopes ?? []).includes("sync")) throw new HttpErr(401, "Nicht erlaubt.");
      who = { cron: true };
    } else {
      if (route === "cron") throw new HttpErr(401, "Nicht erlaubt.");
      const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
      if (!jwt || jwt === ANON) throw new HttpErr(401, "Bitte anmelden.");
      const { data, error } = await db.auth.getUser(jwt);
      if (error || !data.user) throw new HttpErr(401, "Bitte anmelden.");
      const anon = (data.user as any).is_anonymous === true;
      if (!anon && (!data.user.email || !data.user.email_confirmed_at)) throw new HttpErr(401, "Bitte mit bestätigter E-Mail anmelden.");
      // Gast-Konten (anonym): ausprobieren ja, aber keine API-Schlüssel speichern und kleineres KI-Limit
      if (anon && ["detect", "connect", "sync"].includes(route)) throw new HttpErr(403, "Als Gast kannst du keine Dienste verbinden. Melde dich mit Google an, um API-Schlüssel sicher zu speichern.");
      const userClient = createClient(URL_, ANON, { global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false } });
      const { data: adm } = anon ? { data: false } : await userClient.rpc("cc_is_admin");
      who = { uid: data.user.id, email: data.user.email ?? "", admin: adm === true, guest: anon } as any;
    }
    return json(await handler(who, body, db));
  } catch (e) {
    // Fehlerzentrale: Fehler, die Nutzer sehen (außer Anmelde-/Limit-Hinweisen), landen gruppiert beim Admin
    const st = e instanceof HttpErr ? e.status : 500;
    if (![401, 403, 404, 429].includes(st)) {
      try { await SVC.rpc("nx_log_error", { p: { source: "api", route: `nx-api/${route}`, message: e instanceof HttpErr ? e.message : String(e).slice(0, 300), stack: e instanceof HttpErr ? "" : String((e as Error)?.stack ?? "").slice(0, 2000), status: String(st) } }); } catch { /* nie am Melden scheitern */ }
    }
    if (e instanceof HttpErr) return json({ error: e.message }, e.status);
    console.error(route, String(e).slice(0, 300));
    return json({ error: "Interner Fehler." }, 500);
  }
});
