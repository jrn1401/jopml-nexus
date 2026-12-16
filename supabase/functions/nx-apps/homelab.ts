// Homelab-Rechner für das Claude-Status-Display (GET /status?homelab=1).
// Reine Funktionen ohne Abhängigkeiten, damit sie auch mit Node getestet werden können
// (node --experimental-strip-types supabase/functions/nx-apps/homelab.test.ts).
//
// Ein Homelab-Rechner ist eine App, die der Homelab-Agent (Repo jrn1401/homelab-kit) angelegt hat:
// platform endet auf -server, -ai-node, -pc oder -pi (z. B. "Linux-server", "Windows-ai-node").

export const HOMELAB_ROLES = ["server", "ai-node", "pc", "pi"] as const;
export const MAX_NODES = 12;
// PostgREST-Filter für .or(): nur Plattformen mit Rollen-Endung (Feinprüfung macht roleOf).
export const HOMELAB_PLATFORM_FILTER = HOMELAB_ROLES.map((r) => `platform.ilike.*-${r}`).join(",");

export type AppRow = {
  name: string; platform: string | null; host?: string | null; status: string;
  metrics?: Record<string, unknown> | null; poll_seconds?: number | null; last_seen?: string | null;
};
export type HomelabNode = {
  name: string; role: string; status: "online" | "offline" | "warnung" | "fehler"; last_seen: string | null;
  ram_used_pct: number | null; disk_free_pct: number | null; load_1m: number | null; containers: number | null;
  warn: string | null;
};

export function roleOf(platform: string | null | undefined): string | null {
  const m = /-(server|ai-node|pc|pi)$/.exec(String(platform ?? ""));
  return m ? m[1] : null;
}

const num = (v: unknown, lo: number, hi: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : null;

export function isStale(lastSeen: string | null | undefined, pollSeconds: number | null | undefined, now: number): boolean {
  return !lastSeen || now - new Date(lastSeen).getTime() > Math.max((pollSeconds || 30) * 3, 90) * 1000;
}

// Nur Kennzahlen, die das Display braucht – keine Hostnamen, IPs oder Rechnerdetails.
export function toNode(app: AppRow, now: number): HomelabNode | null {
  const role = roleOf(app.platform);
  if (!role) return null;
  const m = app.metrics ?? {};
  const stale = isStale(app.last_seen, app.poll_seconds, now);
  const ram = num(m.ram_used_pct, 0, 100), disk = num(m.disk_free_pct, 0, 100);
  let status: HomelabNode["status"] = stale ? "offline" : app.status === "fehler" ? "fehler" : app.status === "warnung" ? "warnung" : "online";
  let warn: string | null = null;
  if (stale) warn = "offline";
  else if (disk !== null && disk < 10) warn = `Platte fast voll (${disk} % frei)`;
  else if (ram !== null && ram > 92) warn = `RAM ${ram} %`;
  if (warn && status === "online") status = "warnung";
  return {
    name: String(app.name).slice(0, 40), role, status, last_seen: app.last_seen ?? null,
    ram_used_pct: ram, disk_free_pct: disk, load_1m: num(m.load_1m, 0, 999),
    containers: typeof m.containers === "number" ? Math.max(0, Math.round(m.containers)) : null, warn,
  };
}

const ORDER: Record<string, number> = { server: 0, "ai-node": 1, pi: 2, pc: 3 };
export function homelabList(apps: AppRow[], now: number): { nodes: HomelabNode[]; online: number; total: number } {
  const nodes = apps.map((a) => toNode(a, now)).filter((n): n is HomelabNode => !!n)
    .sort((a, b) => (ORDER[a.role] - ORDER[b.role]) || a.name.localeCompare(b.name)).slice(0, MAX_NODES);
  return { nodes, online: nodes.filter((n) => n.status !== "offline").length, total: nodes.length };
}
