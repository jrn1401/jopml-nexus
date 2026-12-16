// Mindmap mit automatischer Einordnung: Begriffe werden in ein Feld getippt und landen am
// passenden Ast. Reine Funktionen ohne DOM (App, Tests, MCP).
//
// Einordnung, in dieser Reihenfolge:
//  1. ausdrücklich: „Oberbegriff > Begriff“ oder „Oberbegriff: Begriff“ (Oberbegriff wird bei Bedarf angelegt)
//  2. eingerückte Zeilen gehören zur Zeile darüber
//  3. Wortähnlichkeit zu vorhandenen Knoten (gleiche Wörter, Wortstämme, zusammengesetzte Wörter
//     wie „Fußballtraining“ → „Fußball“); bei Gleichstand gewinnt der speziellere (tiefere) Knoten
//  4. erkennbare Art des Eintrags (Datum/Uhrzeit → Termine, Betrag → Kosten, Tätigkeit → Aufgaben,
//     Frage → Fragen, Idee → Ideen): vorhandene Gruppe mit passendem Namen, sonst neue Gruppe
//  5. sonst: neuer Ast an der Mitte

import { layoutGraph } from "./layout.ts";
import type { DiagramConnection, DiagramElement, NexusDiagram } from "./structured.ts";

export type IdeaStatus = "neu" | "geprüft" | "in Arbeit" | "erledigt";
export interface MindNode {
  id: string; label: string; parent: string | null; stroke?: string; fill?: string;
  /** Ideen-Vault: Notiz (Markdown), Schlagwörter, Status, angelegt am (ISO), Herkunft */
  note?: string; tags?: string[]; status?: IdeaStatus; created?: string; source?: string;
  /** angeheftet, zuletzt geändert (ISO), frühere Fassungen der Notiz (neueste zuerst) */
  pinned?: boolean; updated?: string; history?: { at: string; note: string }[];
}
export interface MindMap { id: string; nodes: MindNode[]; }
export interface Placement { label: string; nodeId: string | null; parentLabel: string; reason: string; skipped?: boolean; }

export const MINDMAP_META = "mindmap";

/** Astfarben (Linie, Fläche) – kräftig genug für hellen und dunklen Canvas */
export const BRANCH_COLORS: [string, string][] = [
  ["#9c5b1f", "#ffd8a8"], ["#5f3dc4", "#e5dbff"], ["#2b8a3e", "#d3f9d8"], ["#1971c2", "#d0ebff"],
  ["#c92a2a", "#ffe3e3"], ["#0c8599", "#c5f6fa"], ["#a61e4d", "#ffdeeb"], ["#5c940d", "#e9fac8"],
  ["#d9480f", "#ffe8cc"], ["#364fc7", "#dbe4ff"],
];
export const ROOT_COLORS: [string, string] = ["#7a4a14", "#e2a65b"];

let counter = 0;
export const newNodeId = () => `k${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function createMindMap(title: string, id = `mm${Math.random().toString(36).slice(2, 10)}`, nodeId = newNodeId): MindMap {
  return { id, nodes: [{ id: nodeId(), label: title.trim() || "Mindmap", parent: null }] };
}

export const rootOf = (m: MindMap) => m.nodes.find((n) => n.parent === null) ?? m.nodes[0];

// ---------------------------------------------------------------- Wörter vergleichen

export function normalize(s: string): string {
  return s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const STOP = new Set(("der die das den dem des ein eine einen einem einer eines und oder aber mit ohne fuer von vom zu zum zur im in am an auf aus bei nach " +
  "ueber unter vor hinter neben bis ist sind war sein noch mehr sehr auch nur nicht kein keine the and or of to for with my mein meine dein deine unser").split(" "));

export function tokens(s: string): string[] {
  return normalize(s).split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
}

const SUFFIXES = ["ungen", "ung", "heiten", "heit", "keiten", "keit", "innen", "in", "en", "er", "es", "e", "n", "s"];
export function stem(w: string): string {
  for (const s of SUFFIXES) if (w.endsWith(s) && w.length - s.length >= 4) return w.slice(0, -s.length);
  return w;
}

function pair(t: string, n: string): number {
  if (t === n || stem(t) === stem(n)) return 3;
  const [a, b] = t.length <= n.length ? [t, n] : [n, t];
  if (a.length >= 4 && (b.startsWith(a) || b.startsWith(stem(a)))) return 2; // Fußball ↔ Fußballtraining
  if (a.length >= 5 && b.includes(stem(a))) return 1.5;                     // Aufgaben ↔ Hausaufgaben
  return 0;
}

/** Ähnlichkeit zweier Beschriftungen (0 = nichts gemeinsam). */
export function similarity(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  let sum = 0, hits = 0;
  for (const t of ta) {
    const best = Math.max(0, ...tb.map((n) => pair(t, n)));
    if (best > 0) { sum += best; hits++; }
  }
  return hits ? sum / Math.sqrt(Math.max(1, hits)) + (hits - 1) * 0.5 : 0;
}

// ---------------------------------------------------------------- Art des Eintrags

interface Category { name: string; aliases: string[]; test: (raw: string, toks: string[]) => boolean; }
const has = (toks: string[], words: string[]) => toks.some((t) => words.some((w) => t === w || stem(t) === stem(w) || (w.length >= 5 && t.startsWith(w))));
export const CATEGORIES: Category[] = [
  { name: "Termine", aliases: ["termine", "termin", "zeitplan", "kalender", "fristen", "deadlines", "daten"],
    test: (raw, t) => /\b\d{1,2}\.\d{1,2}\.(\d{2,4})?(?!\d)/.test(raw) || /\b\d{1,2}[:.]\d{2}\s*uhr\b/i.test(raw) || /\b\d{1,2}:\d{2}\b/.test(raw) ||
      has(t, ["termin", "treffen", "meeting", "deadline", "frist", "montag", "dienstag", "mittwoch", "donnerstag", "freitag", "samstag", "sonntag", "januar", "februar", "maerz", "april", "juni", "juli", "august", "september", "oktober", "november", "dezember", "uhr", "morgen", "heute", "uebermorgen", "geburtstag"]) },
  { name: "Kosten", aliases: ["kosten", "finanzen", "budget", "geld", "ausgaben", "preise", "einnahmen"],
    test: (raw, t) => /€|\$|\b(eur|euro|chf|usd)\b/i.test(raw) || has(t, ["preis", "kosten", "budget", "rechnung", "bezahlen", "miete", "gehalt", "gebuehr", "ausgabe", "einnahme"]) },
  { name: "Fragen", aliases: ["fragen", "offene fragen", "klaeren", "unklar"], test: (raw) => /\?\s*$/.test(raw) },
  { name: "Aufgaben", aliases: ["aufgaben", "todo", "todos", "to dos", "erledigen", "tasks"],
    test: (raw, t) => /^\s*(\[\s?\]|todo\b)/i.test(raw) || has(t, ["kaufen", "anrufen", "schreiben", "erledigen", "bestellen", "buchen", "schicken", "senden", "pruefen", "lernen", "abgeben", "besorgen", "reparieren", "aufraeumen", "vorbereiten", "erstellen", "einrichten", "kuendigen", "beantragen", "todo"]) },
  { name: "Ideen", aliases: ["ideen", "idee", "einfaelle", "brainstorming", "vorschlaege"], test: (_raw, t) => has(t, ["idee", "vielleicht", "koennte", "waere", "vorschlag"]) },
];

export function categoryOf(raw: string): Category | null {
  const t = tokens(raw);
  return CATEGORIES.find((c) => c.test(raw, t)) ?? null;
}

// ---------------------------------------------------------------- Einordnen

function depthOf(m: MindMap, id: string): number {
  let d = 0, cur = m.nodes.find((n) => n.id === id);
  while (cur?.parent) { d++; cur = m.nodes.find((n) => n.id === cur!.parent); if (d > 100) break; }
  return d;
}

const sameLabel = (a: string, b: string) => normalize(a) === normalize(b);

/** Wohin gehört ein neuer Begriff? Legt keine Knoten an. */
export function classify(m: MindMap, label: string): { parent: string; reason: string; createCategory?: string } {
  const root = rootOf(m);
  const cat = categoryOf(label);
  const scored = m.nodes.filter((n) => n.id !== root.id).map((n) => {
    let s = similarity(label, n.label);
    if (cat && cat.aliases.some((a) => sameLabel(a, n.label))) s += 2.5;
    return { n, s, depth: depthOf(m, n.id) };
  }).filter((x) => x.s >= 1.5).sort((a, b) => b.s - a.s || b.depth - a.depth);
  if (scored.length) {
    const best = scored[0];
    const viaCat = cat && cat.aliases.some((a) => sameLabel(a, best.n.label)) && similarity(label, best.n.label) < 1.5;
    return { parent: best.n.id, reason: viaCat ? `erkannt als ${cat!.name}` : `passt zu „${best.n.label}“` };
  }
  if (cat) return { parent: root.id, reason: `neue Gruppe „${cat.name}“`, createCategory: cat.name };
  return { parent: root.id, reason: "neuer Ast" };
}

/** Zerlegt eine Eingabe: Zeilen, Einrückung, „A > B“ und „A: B“. */
export interface Entry { label: string; path: string[]; indent: number; }
export function parseEntries(text: string): Entry[] {
  const out: Entry[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    if (!raw.trim()) continue;
    const lead = raw.match(/^[\t ]*/)![0].replace(/\t/g, "  ").length;
    const line = raw.replace(/^\s*([-*•]|\d+[.)])\s+/, "").trim();
    if (!line) continue;
    let parts: string[];
    if (line.includes(">")) parts = line.split(">").map((p) => p.trim()).filter(Boolean);
    else {
      // „Thema: Begriff“ – aber nicht bei Uhrzeiten (14:30) oder Links (https://)
      const m = line.match(/^([^:]{1,40}?)\s*:\s+(.+)$/);
      parts = m && !/\d$/.test(m[1]) && !/^https?$/i.test(m[1]) ? [m[1].trim(), m[2].trim()] : [line];
    }
    out.push({ label: parts[parts.length - 1], path: parts.slice(0, -1), indent: lead });
  }
  return out;
}

/**
 * Fügt Begriffe ein und ordnet sie zu. Gibt eine neue MindMap zurück (die alte bleibt unverändert)
 * und pro Begriff, wo er gelandet ist und warum.
 */
export function addEntries(m: MindMap, text: string, nodeId = newNodeId): { map: MindMap; placements: Placement[] } {
  const map: MindMap = { id: m.id, nodes: m.nodes.map((n) => ({ ...n })) };
  const root = rootOf(map);
  const placements: Placement[] = [];
  const labelOf = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  const findChild = (parent: string, label: string) => map.nodes.find((n) => n.parent === parent && sameLabel(n.label, label));
  const findAny = (label: string) => map.nodes.find((n) => sameLabel(n.label, label));
  const add = (label: string, parent: string) => { const n: MindNode = { id: nodeId(), label, parent }; map.nodes.push(n); return n; };

  const entries = parseEntries(text);
  const stack: { indent: number; id: string }[] = [];
  for (const e of entries) {
    while (stack.length && stack[stack.length - 1].indent >= e.indent) stack.pop();
    const indentParent = stack.length ? stack[stack.length - 1].id : null;
    let parent: string;
    let reason: string;
    if (e.path.length) {
      let cur = indentParent ?? root.id;
      e.path.forEach((p, i) => {
        if (i === 0 && !indentParent && sameLabel(p, root.label)) return; // „Projekt > X“ mit Projekt = Mitte
        const hit = findChild(cur, p) ?? (i === 0 && !indentParent ? findAny(p) : undefined);
        cur = hit ? hit.id : add(p, cur).id;
      });
      parent = cur;
      reason = `unter „${labelOf(parent)}“ (angegeben)`;
    } else if (indentParent) {
      parent = indentParent;
      reason = `unter „${labelOf(parent)}“ (eingerückt)`;
    } else if (sameLabel(e.label, root.label)) {
      // die Mitte selbst (z. B. erste Zeile einer Gliederung) – nicht als Begriff einordnen
      placements.push({ label: e.label, nodeId: root.id, parentLabel: root.label, reason: "ist die Mitte", skipped: true });
      stack.push({ indent: e.indent, id: root.id });
      continue;
    } else {
      const c = classify(map, e.label);
      parent = c.parent;
      reason = c.reason;
      if (c.createCategory) parent = (findChild(root.id, c.createCategory) ?? add(c.createCategory, root.id)).id;
    }
    const dup = findChild(parent, e.label) ?? (!e.path.length && !indentParent ? findAny(e.label) : undefined);
    if (dup) {
      placements.push({ label: e.label, nodeId: dup.id, parentLabel: labelOf(dup.parent ?? root.id), reason: "schon vorhanden", skipped: true });
      stack.push({ indent: e.indent, id: dup.id });
      continue;
    }
    const n = add(e.label, parent);
    placements.push({ label: e.label, nodeId: n.id, parentLabel: labelOf(parent), reason });
    stack.push({ indent: e.indent, id: n.id });
  }
  return { map, placements };
}

/** Knoten (mit allen Unterknoten) entfernen. */
export function removeNode(m: MindMap, id: string): MindMap {
  const drop = new Set([id]);
  let grew = true;
  while (grew) { grew = false; for (const n of m.nodes) if (n.parent && drop.has(n.parent) && !drop.has(n.id)) { drop.add(n.id); grew = true; } }
  return { id: m.id, nodes: m.nodes.filter((n) => !drop.has(n.id) || n.parent === null) };
}

/** Aus einer eingerückten Liste (erste Zeile = Mitte). */
export function mindMapFromOutline(text: string, id?: string, nodeId = newNodeId): MindMap {
  const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
  const title = (lines.shift() ?? "Mindmap").replace(/^\s*[-*•]\s+/, "").trim();
  const m = createMindMap(title, id, nodeId);
  if (!lines.length) return m;
  // Mitte als erste Zeile, alles andere eine Stufe tiefer → oberste Listenebene = Äste der Mitte
  const minIndent = Math.min(...lines.map((l) => l.match(/^[\t ]*/)![0].replace(/\t/g, "  ").length));
  return addEntries(m, [title, ...lines.map((l) => `  ${l.replace(/\t/g, "  ").slice(minIndent)}`)].join("\n"), nodeId).map;
}

// ---------------------------------------------------------------- Zeichnen

/** Zusatzdaten eines Knotens (Ideen-Vault) für customData – nur gesetzte Felder. */
export function noteMeta(n: MindNode): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  if (n.note) o.mindNote = n.note;
  if (n.tags?.length) o.mindTags = n.tags;
  if (n.status) o.mindStatus = n.status;
  if (n.created) o.mindCreated = n.created;
  if (n.source) o.mindSource = n.source;
  if (n.pinned) o.mindPinned = true;
  if (n.updated) o.mindUpdated = n.updated;
  if (n.history?.length) o.mindHistory = n.history;
  return o;
}

/** Gegenstück zu noteMeta: liest die Zusatzdaten aus customData. */
export function noteFromMeta(cd: Record<string, unknown> | undefined): Pick<MindNode, "note" | "tags" | "status" | "created" | "source" | "pinned" | "updated" | "history"> {
  const o: Pick<MindNode, "note" | "tags" | "status" | "created" | "source" | "pinned" | "updated" | "history"> = {};
  if (!cd) return o;
  if (typeof cd.mindNote === "string" && cd.mindNote) o.note = cd.mindNote;
  if (Array.isArray(cd.mindTags)) o.tags = cd.mindTags.filter((t): t is string => typeof t === "string");
  if (typeof cd.mindStatus === "string" && ["neu", "geprüft", "in Arbeit", "erledigt"].includes(cd.mindStatus)) o.status = cd.mindStatus as IdeaStatus;
  if (typeof cd.mindCreated === "string") o.created = cd.mindCreated;
  if (typeof cd.mindSource === "string") o.source = cd.mindSource;
  if (cd.mindPinned === true) o.pinned = true;
  if (typeof cd.mindUpdated === "string") o.updated = cd.mindUpdated;
  if (Array.isArray(cd.mindHistory)) o.history = cd.mindHistory.filter((h): h is { at: string; note: string } => !!h && typeof h.at === "string" && typeof h.note === "string").slice(0, 5);
  return o;
}

function wrap(label: string, max = 24): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && (cur + " " + w).length > max) { lines.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [label];
}

export function nodeSize(label: string, isRoot: boolean): { width: number; height: number; text: string; fontSize: number } {
  const fontSize = isRoot ? 22 : 17;
  const lines = wrap(label, isRoot ? 18 : 24);
  const longest = Math.max(...lines.map((l) => l.length));
  const width = Math.round(Math.min(isRoot ? 320 : 300, Math.max(isRoot ? 190 : 110, longest * fontSize * 0.56 + (isRoot ? 70 : 36))));
  const height = Math.round((isRoot ? 64 : 24) + lines.length * fontSize * 1.3);
  return { width, height, text: lines.join("\n"), fontSize };
}

/** Farben aller Knoten: eigene Farbe, sonst Farbe des Astes (Kind erbt vom Elternknoten). */
export function colorsOf(m: MindMap): Map<string, [string, string]> {
  const root = rootOf(m);
  const out = new Map<string, [string, string]>();
  out.set(root.id, [root.stroke ?? ROOT_COLORS[0], root.fill ?? ROOT_COLORS[1]]);
  const kids = (id: string) => m.nodes.filter((n) => n.parent === id);
  const used = new Set(kids(root.id).filter((k) => k.stroke).map((k) => k.stroke));
  let next = 0;
  const pickFree = () => {
    for (let i = 0; i < BRANCH_COLORS.length; i++) { const c = BRANCH_COLORS[(next + i) % BRANCH_COLORS.length]; if (!used.has(c[0])) { next += i + 1; used.add(c[0]); return c; } }
    return BRANCH_COLORS[next++ % BRANCH_COLORS.length];
  };
  const walk = (id: string, inherit: [string, string] | null) => {
    for (const k of kids(id)) {
      const base = inherit ?? pickFree();
      const c: [string, string] = [k.stroke ?? base[0], k.fill ?? base[1]];
      out.set(k.id, c);
      walk(k.id, c);
    }
  };
  walk(root.id, null);
  return out;
}

/**
 * Wandelt die Mindmap in ein nexus-diagram. Die Mitte liegt an `origin` (linke obere Ecke).
 * `idFor` vergibt die Element-IDs (pro Zeichnen neu, damit alte Elemente sauber gelöscht werden können).
 */
export function mindMapToDiagram(m: MindMap, origin = { x: 0, y: 0 }, idFor = (nodeId: string) => `mm-${nodeId}`): Partial<NexusDiagram> & { elements: DiagramElement[]; connections: DiagramConnection[] } {
  const root = rootOf(m);
  const ids = new Set(m.nodes.map((n) => n.id));
  const parentOf = (n: MindNode) => (n.parent && ids.has(n.parent) ? n.parent : n.id === root.id ? null : root.id);
  const sizes = new Map(m.nodes.map((n) => [n.id, nodeSize(n.label, n.id === root.id)]));
  const edges = m.nodes.filter((n) => parentOf(n)).map((n) => ({ from: parentOf(n)!, to: n.id }));
  const pos = layoutGraph(m.nodes.map((n) => ({ id: n.id, width: sizes.get(n.id)!.width, height: sizes.get(n.id)!.height })), edges, { mode: "mindmap", gapX: 44, gapY: 26, origin });
  const colors = colorsOf(m);
  const elements: DiagramElement[] = m.nodes.map((n) => {
    const s = sizes.get(n.id)!, p = pos.get(n.id) ?? origin, [stroke, fill] = colors.get(n.id) ?? ROOT_COLORS;
    const isRoot = n.id === root.id;
    return {
      id: idFor(n.id), type: isRoot ? "ellipse" : "rounded-rectangle", label: s.text, x: Math.round(p.x), y: Math.round(p.y), width: s.width, height: s.height,
      style: { stroke, fill, strokeWidth: isRoot ? 3 : 2, fontSize: s.fontSize, color: isRoot ? "#1e1e1e" : undefined },
      meta: { [MINDMAP_META]: m.id, mindNode: n.id, mindParent: parentOf(n), mindLabel: n.label, ...noteMeta(n) },
    };
  });
  const connections: DiagramConnection[] = edges.map((e) => ({
    id: `${idFor(e.to)}-c`, from: idFor(e.from), to: idFor(e.to), routing: "curved", endArrow: null,
    style: { stroke: colors.get(e.to)?.[0] ?? "#495057", strokeWidth: 2 }, meta: { [MINDMAP_META]: m.id },
  }));
  return { elements, connections, layout: "mindmap" };
}
