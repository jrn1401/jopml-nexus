// Zusammenführen zweier Stände einer Zeichnung auf Element-Ebene.
// Jedes Excalidraw-Element trägt `version` (steigt bei jeder Änderung) und `versionNonce`
// (Zufallszahl als Gleichstand-Entscheider). Gelöschte Elemente bleiben mit `isDeleted: true`
// erhalten, damit sich Löschungen ebenfalls synchronisieren.
// Regel: pro Element gewinnt die höhere Version, bei Gleichstand die kleinere versionNonce
// (dieselbe Regel wie Excalidraws eigene Kollaboration). Dadurch geht keine Änderung verloren,
// die nur auf einer Seite gemacht wurde, und beide Geräte kommen zum selben Ergebnis.

export interface MergeableElement {
  id: string;
  version: number;
  versionNonce: number;
  isDeleted?: boolean;
  index?: string | null;
  [key: string]: unknown;
}

export interface MergeResult<T extends MergeableElement> {
  elements: T[];
  /** Elemente, bei denen beide Seiten unterschiedliche Änderungen hatten (die Verliererseite wurde verworfen) */
  conflicts: string[];
  /** true, wenn das Ergebnis vom lokalen Stand abweicht */
  changedLocal: boolean;
  /** true, wenn das Ergebnis vom entfernten Stand abweicht */
  changedRemote: boolean;
}

export function pickWinner<T extends MergeableElement>(a: T, b: T): T {
  if (a.version !== b.version) return a.version > b.version ? a : b;
  if (a.versionNonce !== b.versionNonce) return a.versionNonce < b.versionNonce ? a : b;
  return a;
}

/**
 * Führt lokale und entfernte Elemente zusammen.
 * @param base Optional: gemeinsamer Ausgangsstand. Damit lassen sich echte Konflikte
 *             (beide Seiten haben dasselbe Element verändert) von einseitigen Änderungen unterscheiden.
 */
export function mergeElements<T extends MergeableElement>(local: readonly T[], remote: readonly T[], base?: readonly T[]): MergeResult<T> {
  const baseMap = new Map((base ?? []).map((e) => [e.id, e]));
  const remoteMap = new Map(remote.map((e) => [e.id, e]));
  const localMap = new Map(local.map((e) => [e.id, e]));
  const out: T[] = [];
  const conflicts: string[] = [];
  let changedLocal = false;
  let changedRemote = false;
  const seen = new Set<string>();

  // Reihenfolge: lokale Reihenfolge beibehalten, neue entfernte Elemente an ihrer Stelle einfügen
  const order: string[] = [];
  for (const e of local) order.push(e.id);
  let insertAt = 0;
  for (const e of remote) {
    const i = order.indexOf(e.id);
    if (i >= 0) insertAt = i + 1;
    else { order.splice(insertAt, 0, e.id); insertAt++; }
  }

  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && r) {
      const w = pickWinner(l, r);
      const b = baseMap.get(id);
      if (b && l.version !== b.version && r.version !== b.version && (l.version !== r.version || l.versionNonce !== r.versionNonce)) conflicts.push(id);
      if (w !== l) changedLocal = true;
      if (w !== r) changedRemote = true;
      out.push(w);
    } else if (l) {
      out.push(l);
      changedRemote = true;
    } else if (r) {
      out.push(r);
      changedLocal = true;
    }
  }

  // Fraktionale Indizes (Excalidraw-Ebenenreihenfolge) respektieren, falls vorhanden
  if (out.every((e) => typeof e.index === "string")) {
    out.sort((a, b) => ((a.index as string) < (b.index as string) ? -1 : (a.index as string) > (b.index as string) ? 1 : 0));
  }
  return { elements: out, conflicts, changedLocal, changedRemote };
}

/** Prüft, ob sich zwei Elementlisten inhaltlich unterscheiden (über id+version+nonce). */
export function sameElements(a: readonly MergeableElement[], b: readonly MergeableElement[]): boolean {
  if (a.length !== b.length) return false;
  const m = new Map(a.map((e) => [e.id, e]));
  for (const e of b) {
    const o = m.get(e.id);
    if (!o || o.version !== e.version || o.versionNonce !== e.versionNonce) return false;
  }
  return true;
}

/** Stabiler Fingerabdruck einer Elementliste (für „gibt es ungespeicherte Änderungen?“). */
export function sceneFingerprint(elements: readonly MergeableElement[]): string {
  let h = 2166136261;
  for (const e of elements) {
    const s = `${e.id}:${e.version}:${e.versionNonce};`;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  return `${elements.length}-${(h >>> 0).toString(36)}`;
}
