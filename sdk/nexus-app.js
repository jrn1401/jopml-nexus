// JOPML Nexus – App-SDK (JavaScript, ohne Abhängigkeiten). Läuft in Node 18+, Deno, Bun und im Browser.
// Verbindet eine App mit der App-Zentrale in Nexus: anmelden + kalibrieren, Heartbeat, Logs, Daten, Befehle.
//
//   import { NexusApp } from "https://jrn1401.github.io/jopml-nexus/sdk/nexus-app.js"; // oder Datei kopieren
//   const nexus = new NexusApp({
//     key: process.env.NEXUS_APP_KEY,           // Verbindungsschlüssel nxk_… (NIE ins Repo schreiben)
//     version: "1.2.0", platform: "node",
//     metrics: () => ({ queue: jobs.length }),  // wird bei jedem Heartbeat gesendet
//     processes: () => [{ name: "worker", status: "läuft" }],
//     commands: {
//       "cache.clear": { description: "Cache leeren", run: async () => { cache.clear(); return { ok: true }; } },
//       "render.start": { description: "Render starten", params: { id: { type: "string", required: true } }, run: async ({ id }) => start(id) },
//     },
//     saveKey: (k) => fs.writeFileSync(".nexus-key", k),   // optional: erlaubt die automatische Schlüssel-Rotation
//   });
//   await nexus.start();
//   nexus.log("info", "Gestartet");  nexus.set("config", { mode: "prod" });

export const NEXUS_APPS_URL = "https://qeomooxbfpwvcprvmows.supabase.co/functions/v1/nx-apps";

export class NexusApp {
  constructor(opts = {}) {
    if (!/^nxk_[0-9a-f]{48}$/.test(opts.key || "")) throw new Error("NexusApp: gültiger Verbindungsschlüssel (nxk_…) fehlt");
    this.o = { url: NEXUS_APPS_URL, commands: {}, metricDefs: [], dataDefs: [], links: [], ...opts };
    this.key = opts.key;
    this.token = null;
    this.poll = opts.pollSeconds || 30;
    this.buf = [];
    this.status = "online"; this.statusText = null;
    this.timer = null; this.flushTimer = null; this.stopped = false; this.fails = 0;
  }

  manifest() {
    const c = this.o.commands;
    return {
      version: this.o.version, platform: this.o.platform, host: this.o.host, poll_seconds: this.poll,
      commands: Object.entries(c).map(([name, d]) => ({ name, description: d.description, params: d.params || {}, danger: !!d.danger })),
      metrics: this.o.metricDefs, data: this.o.dataDefs, links: this.o.links,
    };
  }

  async req(path, body, auth = this.token, method = "POST") {
    const r = await fetch(this.o.url + path, {
      method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${auth}` },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    });
    let d = null; try { d = await r.json(); } catch { /* leer */ }
    if (!r.ok) { const e = new Error(d?.error || `HTTP ${r.status}`); e.code = d?.code; e.status = r.status; throw e; }
    return d;
  }

  async connect() {
    const d = await this.req("/connect", { manifest: this.manifest(), can_store_key: typeof this.o.saveKey === "function" }, this.key);
    this.token = d.token; this.poll = d.poll_seconds || this.poll; this.appId = d.app_id;
    if (d.next_key && this.o.saveKey) { await this.o.saveKey(d.next_key); this.key = d.next_key; }
    return d;
  }

  async start() {
    this.stopped = false;
    await this.connect();
    this.flushTimer = setInterval(() => this.flush().catch(() => {}), 5000);
    this.loop();
    return this;
  }

  loop() {
    if (this.stopped) return;
    const wait = Math.min(300, this.poll * (this.fails ? Math.min(2 ** this.fails, 10) : 1)) * 1000;
    this.timer = setTimeout(async () => { await this.beat(); this.loop(); }, this.first === false ? wait : 1000);
    this.first = false;
  }

  async beat() {
    try {
      const metrics = this.o.metrics ? await this.o.metrics() : undefined;
      const processes = this.o.processes ? await this.o.processes() : undefined;
      const d = await this.req("/heartbeat", { status: this.status, status_text: this.statusText, metrics, processes, version: this.o.version });
      this.fails = 0;
      if (d.token) this.token = d.token;
      if (d.poll_seconds) this.poll = d.poll_seconds;
      for (const c of d.commands || []) await this.run(c);
    } catch (e) {
      if (e.status === 401) { try { await this.connect(); this.fails = 0; return; } catch { /* unten */ } }
      this.fails++;
      this.o.onError?.(e);
    }
  }

  async run(c) {
    const h = c.action === "ping" ? { run: async () => ({ pong: true, at: new Date().toISOString() }) } : this.o.commands[c.action];
    let status = "ok", message = null, result = null;
    if (!h) { status = "abgelehnt"; message = "Unbekannter Befehl"; }
    else {
      try {
        for (const [p, def] of Object.entries(h.params || {})) if (def.required && (c.params?.[p] === undefined || c.params?.[p] === "")) throw new Error(`Parameter „${p}“ fehlt`);
        result = (await h.run(c.params || {}, c)) ?? null;
      } catch (e) { status = "fehler"; message = String(e?.message || e).slice(0, 500); }
    }
    await this.req(`/commands/${c.id}/result`, { status, message, result }).catch((e) => this.o.onError?.(e));
  }

  log(level, message, data, source) {
    this.buf.push({ level, message: String(message).slice(0, 2000), data, source, at: new Date().toISOString() });
    if (this.buf.length >= 100 || level === "error") this.flush().catch(() => {});
  }
  async flush() {
    if (!this.buf.length || !this.token) return;
    const logs = this.buf.splice(0, 100);
    try { await this.req("/logs", { logs }); } catch (e) { if (e.status !== 429) this.buf.unshift(...logs.slice(0, 200 - this.buf.length)); throw e; }
  }

  async set(key, value) { return this.req("/data", { data: { [key]: value } }); }
  async setMany(obj) { return this.req("/data", { data: obj }); }
  setStatus(status, text = null) { this.status = status; this.statusText = text; }  // online | warnung | fehler

  async stop() {
    this.stopped = true; clearTimeout(this.timer); clearInterval(this.flushTimer);
    await this.flush().catch(() => {});
    if (this.token) await this.req("/disconnect", {}).catch(() => {});
  }
}
