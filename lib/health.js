// Server-Erreichbarkeit: prüft, ob Supabase (Anmeldung + Datenbank) antwortet.
// Hintergrund: Am 14.12.2026 ist die Supabase-Datenbank zweimal abgestürzt. Nexus zeigte dann die
// Anmeldeseite mit einem unklaren Fehler, obwohl man angemeldet war – und neu anmelden ging auch nicht.
// Jetzt erkennt Nexus den Ausfall, sagt es klar und verbindet sich von selbst wieder.
import { CONFIG } from "../config.js";

const withTimeout = (url, opts, ms) => {
  const ctl = new globalThis.AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, { ...opts, signal: ctl.signal, cache: "no-store" }).finally(() => clearTimeout(t));
};

// true = Anmeldedienst und Datenbank antworten; false = (teilweise) nicht erreichbar.
export async function serverUp(ms = 8000) {
  const headers = { apikey: CONFIG.supabaseKey, Authorization: `Bearer ${CONFIG.supabaseKey}` };
  try {
    const [auth, db] = await Promise.all([
      withTimeout(`${CONFIG.supabaseUrl}/auth/v1/health`, { headers }, ms),
      // Kleiner, öffentlicher Datenbank-Aufruf (liest nur Einstellungen)
      withTimeout(`${CONFIG.supabaseUrl}/rest/v1/rpc/cc_public_config`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}" }, ms),
    ]);
    return auth.ok && db.ok;
  } catch { return false; }
}

// Wartet, bis der Server wieder antwortet (prüft mit wachsendem Abstand, höchstens alle 60 s).
export function waitForServer(onUp, onTick) {
  let stop = false, delay = 10_000, timer = null;
  const run = async () => {
    if (stop) return;
    onTick?.("prüft …");
    if (await serverUp()) { stop = true; return onUp(); }
    const next = Date.now() + delay;
    onTick?.(`Nächster Versuch ${new Date(next).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`);
    timer = setTimeout(run, delay);
    delay = Math.min(60_000, Math.round(delay * 1.5));
  };
  timer = setTimeout(run, delay);
  return { now: () => { clearTimeout(timer); delay = 10_000; run(); }, stop: () => { stop = true; clearTimeout(timer); } };
}
