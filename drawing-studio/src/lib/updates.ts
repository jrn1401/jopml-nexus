// Update-Prüfung der Desktop-App: fragt die GitHub-Releases ab (Tag „drawing-studio-vX.Y.Z“).
// Ohne Signaturschlüssel kein stilles Selbst-Update: die App zeigt die neue Version an und öffnet die
// Download-Seite. (Signiertes Auto-Update: siehe DRAWING_STUDIO_DESKTOP.md)
import { CONFIG } from "../config.ts";

export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] ?? 0) - (pb[i] ?? 0); if (d) return Math.sign(d); }
  return 0;
}

export interface UpdateInfo { version: string; url: string; }

export function pickUpdate(releases: { tag_name: string; html_url: string; draft?: boolean; prerelease?: boolean }[], current: string): UpdateInfo | null {
  let best: UpdateInfo | null = null;
  for (const r of releases) {
    const m = r.tag_name.match(/^drawing-studio-v(\d+\.\d+\.\d+)$/);
    if (!m || r.draft || r.prerelease) continue;
    if (compareVersions(m[1], current) > 0 && (!best || compareVersions(m[1], best.version) > 0)) best = { version: m[1], url: r.html_url };
  }
  return best;
}

export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const r = await fetch(CONFIG.releasesApi, { headers: { Accept: "application/vnd.github+json" } });
  if (!r.ok) throw new Error(`Update-Prüfung fehlgeschlagen (HTTP ${r.status})`);
  return pickUpdate(await r.json(), CONFIG.version);
}
