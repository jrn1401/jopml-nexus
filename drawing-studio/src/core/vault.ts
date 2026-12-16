// Ideen-Vault: eine Mindmap, die zugleich Notizsammlung (Obsidian) und Wissensgraph (Graphify) ist.
// Reine Funktionen ohne DOM (App, Tests, MCP).
//
// Speicherung: Der Vault ist eine normale Zeichnung mit dem Titel „Ideen-Vault“. Jede Idee ist ein
// Mindmap-Knoten (customData mindmap/mindNode/mindParent/mindLabel + mindNote/mindTags/mindStatus/
// mindCreated/mindSource). Dadurch läuft der Abgleich mit Nexus über denselben Weg wie jede Zeichnung,
// und die Ideen lassen sich im Editor als Mindmap ansehen und bearbeiten.
//
// KIs (Claude, ChatGPT, Gemini) schreiben nie direkt in den Vault: sie legen eine Zeichnung
// „Ideen-Eingang …“ an (eine Idee pro Zeile). Der Vault übernimmt sie beim Öffnen.

import type { DrawingContent } from "./doc.ts";
import type { RawElement } from "./structured.ts";
import { addEntries, classify, createMindMap, MINDMAP_META, nodeSize, noteFromMeta, normalize, rootOf, similarity, stem, tokens, type IdeaStatus, type MindMap, type MindNode, type Placement } from "./mindmap.ts";

export const VAULT_TITLE = "Ideen-Vault";
export const VAULT_MAP_ID = "vault";
export const INBOX_PREFIX = "Ideen-Eingang";
export const STATUSES: IdeaStatus[] = ["neu", "geprüft", "in Arbeit", "erledigt"];

export function newVault(title = "Meine Ideen"): MindMap {
  return createMindMap(title, VAULT_MAP_ID);
}

type El = RawElement & { customData?: Record<string, unknown>; containerId?: string | null; text?: string; originalText?: string; boundElements?: { id: string; type: string }[] | null };

/** Liest den Vault aus den Elementen einer Zeichnung (ohne Excalidraw). null = kein Vault darin. */
export function vaultFromElements(elements: readonly RawElement[], mapId = VAULT_MAP_ID): MindMap | null {
  const els = (elements as El[]).filter((e) => !e.isDeleted);
  const byId = new Map(els.map((e) => [e.id, e]));
  const textOf = new Map<string, El>();
  for (const e of els) if (e.type === "text" && e.containerId) textOf.set(e.containerId, e);
  const shapes = els.filter((e) => e.customData?.[MINDMAP_META] === mapId && typeof e.customData?.mindNode === "string");
  const root = shapes.find((e) => e.customData!.mindParent === null);
  if (!root) return null;
  const ids = new Set(shapes.map((e) => e.customData!.mindNode as string));
  const rootNode = root.customData!.mindNode as string;
  const seen = new Set<string>();
  const nodes: MindNode[] = [];
  for (const e of shapes) {
    const cd = e.customData!;
    const id = cd.mindNode as string;
    if (seen.has(id)) continue; // doppelt nach gleichzeitigem Bearbeiten auf zwei Geräten
    seen.add(id);
    const stored = String(cd.mindLabel ?? "");
    const t = textOf.get(e.id) ?? (e.boundElements?.find((b) => b.type === "text") ? byId.get(e.boundElements!.find((b) => b.type === "text")!.id) : undefined);
    const raw = (t?.originalText ?? t?.text ?? "").trim();
    const label = !raw || raw === nodeSize(stored, cd.mindParent === null).text ? stored : raw.replace(/\s*\n\s*/g, " ");
    const parent = cd.mindParent === null ? null : ids.has(cd.mindParent as string) ? (cd.mindParent as string) : rootNode;
    nodes.push({ id, label: label || "…", parent, stroke: e.strokeColor as string | undefined, fill: e.backgroundColor as string | undefined, ...noteFromMeta(cd) });
  }
  nodes.sort((a, b) => (a.parent === null ? -1 : b.parent === null ? 1 : 0));
  return { id: mapId, nodes };
}

// ---------------------------------------------------------------- Ideen hinzufügen

export interface IdeaInput { text: string; note?: string; tags?: string[]; source?: string; }

/** Fügt Ideen hinzu und ordnet sie automatisch ein. Gibt neue Map + wohin jede Idee kam zurück. */
export function addIdeas(m: MindMap, ideas: IdeaInput[], now = new Date().toISOString()): { map: MindMap; placements: Placement[] } {
  let map = m;
  const placements: Placement[] = [];
  for (const idea of ideas) {
    const text = idea.text.trim();
    if (!text) continue;
    // #schlagwörter werden zu Tags und stehen nicht mehr im Titel
    const clean = text.replace(/(^|[ \t])#[\p{L}\d_-]{2,30}(?=$|[\s,.;!?])/gmu, "$1").replace(/[ \t]+$/gm, "").trim() || text;
    const r = addEntries(map, clean);
    map = r.map;
    for (const p of r.placements) {
      placements.push(p);
      if (p.skipped || !p.nodeId) continue;
      const n = map.nodes.find((x) => x.id === p.nodeId)!;
      n.created = now;
      n.status = "neu";
      if (idea.source) n.source = idea.source;
      if (idea.note && r.placements[r.placements.length - 1] === p) n.note = idea.note.trim();
      const tags = [...(idea.tags ?? []), ...hashTags(text)];
      if (tags.length) n.tags = [...new Set(tags.map((t) => t.replace(/^#/, "").toLowerCase()))];
    }
    // Gruppen, die beim Einordnen neu angelegt wurden (z. B. „Termine“), bekommen ein Datum
    for (const n of map.nodes) if (!n.created && n.parent !== null) n.created = now;
  }
  return { map, placements };
}

export const hashTags = (s: string) => [...s.matchAll(/(?:^|\s)#([\p{L}\d_-]{2,30})/gu)].map((x) => x[1]);

export function updateNode(m: MindMap, id: string, patch: Partial<Omit<MindNode, "id">>): MindMap {
  return { id: m.id, nodes: m.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}

/** Knoten unter einen anderen Elternknoten hängen (nie unter sich selbst oder eigene Unterknoten). */
export function moveNode(m: MindMap, id: string, parent: string): MindMap {
  if (id === parent || descendants(m, id).has(parent)) return m;
  return updateNode(m, id, { parent });
}

export function descendants(m: MindMap, id: string): Set<string> {
  const out = new Set<string>();
  let grew = true;
  while (grew) { grew = false; for (const n of m.nodes) if (n.parent && (n.parent === id || out.has(n.parent)) && !out.has(n.id)) { out.add(n.id); grew = true; } }
  return out;
}

export function pathOf(m: MindMap, id: string): MindNode[] {
  const out: MindNode[] = [];
  let cur = m.nodes.find((n) => n.id === id);
  while (cur && out.length < 50) { out.unshift(cur); cur = cur.parent ? m.nodes.find((n) => n.id === cur!.parent) : undefined; }
  return out;
}

// ---------------------------------------------------------------- Verwandte Ideen (Graph)

export interface Link { from: string; to: string; kind: "ast" | "verwandt"; weight: number; }

/** Kanten: Ast (Eltern → Kind) und „verwandt“ (ähnliche Wörter, gleiche Schlagwörter, [[Verweise]] in Notizen). */
export function vaultLinks(m: MindMap, minSimilarity = 2): Link[] {
  const links: Link[] = [];
  for (const n of m.nodes) if (n.parent) links.push({ from: n.parent, to: n.id, kind: "ast", weight: 1 });
  const ideas = m.nodes.filter((n) => n.parent !== null);
  const isEdge = (a: string, b: string) => links.some((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
  const byLabel = new Map(m.nodes.map((n) => [normalize(n.label), n.id]));
  for (const n of ideas) {
    for (const ref of wikiLinks(n.note ?? "")) {
      const t = byLabel.get(normalize(ref));
      if (t && t !== n.id && !isEdge(n.id, t)) links.push({ from: n.id, to: t, kind: "verwandt", weight: 3 });
    }
  }
  for (let i = 0; i < ideas.length; i++) for (let j = i + 1; j < ideas.length; j++) {
    const a = ideas[i], b = ideas[j];
    if (isEdge(a.id, b.id)) continue;
    const shared = (a.tags ?? []).filter((t) => (b.tags ?? []).includes(t)).length;
    const s = similarity(`${a.label} ${a.note ?? ""}`, `${b.label} ${b.note ?? ""}`) + shared * 2;
    if (s >= minSimilarity) links.push({ from: a.id, to: b.id, kind: "verwandt", weight: Math.round(s * 10) / 10 });
  }
  return links;
}

export const wikiLinks = (s: string) => [...s.matchAll(/\[\[([^\]|#]{1,120})(?:[#|][^\]]*)?\]\]/g)].map((x) => x[1].trim());

/** Einfaches Kräfte-Layout für die Graph-Ansicht (deterministisch, ohne Zufall). */
export function graphLayout(m: MindMap, links: Link[], size = { width: 1000, height: 700 }, steps = 220): Map<string, { x: number; y: number }> {
  const n = m.nodes.length;
  const pos = new Map<string, { x: number; y: number; vx: number; vy: number }>();
  const root = rootOf(m);
  m.nodes.forEach((node, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 * 3.7, r = node.id === root.id ? 0 : 80 + (i % 7) * 30;
    pos.set(node.id, { x: size.width / 2 + Math.cos(a) * r, y: size.height / 2 + Math.sin(a) * r, vx: 0, vy: 0 });
  });
  const ps = [...pos.entries()];
  for (let s = 0; s < steps; s++) {
    const t = 1 - s / steps;
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i][1], b = ps[j][1];
      let dx = a.x - b.x, dy = a.y - b.y;
      const d2 = Math.max(dx * dx + dy * dy, 25);
      const f = 2600 / d2;
      const d = Math.sqrt(d2); dx /= d; dy /= d;
      a.vx += dx * f; a.vy += dy * f; b.vx -= dx * f; b.vy -= dy * f;
    }
    for (const l of links) {
      const a = pos.get(l.from), b = pos.get(l.to);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.max(1, Math.hypot(dx, dy));
      const want = l.kind === "ast" ? 90 : 150, k = (l.kind === "ast" ? 0.06 : 0.015) * (d - want) / d;
      a.vx += dx * k; a.vy += dy * k; b.vx -= dx * k; b.vy -= dy * k;
    }
    for (const [id, p] of ps) {
      p.vx += (size.width / 2 - p.x) * 0.004; p.vy += (size.height / 2 - p.y) * 0.004;
      if (id === root.id) { p.vx *= 0.3; p.vy *= 0.3; }
      p.x += Math.max(-30, Math.min(30, p.vx)) * t; p.y += Math.max(-30, Math.min(30, p.vy)) * t;
      p.vx *= 0.5; p.vy *= 0.5;
    }
  }
  return new Map(ps.map(([id, p]) => [id, { x: Math.round(p.x), y: Math.round(p.y) }]));
}

// ---------------------------------------------------------------- Prüfen (Aufräum-Vorschläge)

export type Suggestion =
  | { kind: "doppelt"; a: string; b: string; text: string }
  | { kind: "verschieben"; id: string; to: string; text: string }
  | { kind: "aufteilen"; id: string; text: string }
  | { kind: "notiz"; id: string; text: string }
  | { kind: "liegt"; id: string; text: string };

/**
 * Prüft den Vault: doppelte Ideen, Ideen, die inzwischen besser woanders passen, zu volle Äste,
 * Ideen ohne Notiz und Ideen, die lange „neu“ sind. Ändert nichts, liefert nur Vorschläge.
 */
export function reviewVault(m: MindMap, now = Date.now()): Suggestion[] {
  const out: Suggestion[] = [];
  const root = rootOf(m);
  const label = (id: string) => m.nodes.find((n) => n.id === id)?.label ?? "";
  const leaves = m.nodes.filter((n) => n.parent !== null && !m.nodes.some((k) => k.parent === n.id));
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], b = leaves[j];
    if (sameIdea(a.label, b.label)) out.push({ kind: "doppelt", a: a.id, b: b.id, text: `„${a.label}“ und „${b.label}“ sind sich sehr ähnlich – zusammenführen?` });
  }
  // direkt an der Mitte hängende Einzelideen, die jetzt zu einem Ast passen
  for (const n of m.nodes.filter((x) => x.parent === root.id && !m.nodes.some((k) => k.parent === x.id))) {
    const others: MindMap = { id: m.id, nodes: m.nodes.filter((x) => x.id !== n.id && !descendants(m, n.id).has(x.id)) };
    const c = classify(others, n.label);
    if (c.parent !== root.id && !c.createCategory) out.push({ kind: "verschieben", id: n.id, to: c.parent, text: `„${n.label}“ passt unter „${label(c.parent)}“ (${c.reason}).` });
  }
  for (const n of m.nodes) {
    const kids = m.nodes.filter((k) => k.parent === n.id).length;
    if (kids >= 12) out.push({ kind: "aufteilen", id: n.id, text: `„${n.label}“ hat ${kids} Unterpunkte – in kleinere Gruppen aufteilen?` });
  }
  const DAY = 86_400_000;
  for (const n of leaves) {
    const age = n.created ? (now - Date.parse(n.created)) / DAY : 0;
    if ((n.status ?? "neu") === "neu" && age >= 14) out.push({ kind: "liegt", id: n.id, text: `„${n.label}“ ist seit ${Math.floor(age)} Tagen neu – prüfen, starten oder streichen?` });
    else if (!n.note && n.label.split(/\s+/).length <= 2 && age >= 3) out.push({ kind: "notiz", id: n.id, text: `„${n.label}“ hat keine Notiz – ein Satz dazu hilft später.` });
  }
  // je Art höchstens 10 Vorschläge, damit eine Art nicht alles verdrängt
  const per = new Map<string, number>();
  return out.filter((x) => { const c = (per.get(x.kind) ?? 0) + 1; per.set(x.kind, c); return c <= 10; });
}

/** Gleiche Idee? Gleicher Text oder dieselben Wörter (Wortstämme), gleiche Zahlen. */
export function sameIdea(a: string, b: string): boolean {
  if (normalize(a) === normalize(b)) return true;
  const digits = (s: string) => (s.match(/\d+/g) ?? []).join(",");
  if (digits(a) !== digits(b)) return false;
  const ta = [...new Set(tokens(a).map(stem))].sort(), tb = [...new Set(tokens(b).map(stem))].sort();
  return ta.length > 0 && ta.length === tb.length && ta.every((t, i) => t === tb[i]);
}

/** Zwei Ideen zusammenführen: b verschwindet, Notizen/Schlagwörter/Unterpunkte gehen an a. */
export function mergeNodes(m: MindMap, keep: string, drop: string): MindMap {
  const a = m.nodes.find((n) => n.id === keep), b = m.nodes.find((n) => n.id === drop);
  if (!a || !b || b.parent === null || descendants(m, drop).has(keep)) return m;
  const note = [a.note, b.note && b.note !== a.note ? b.note : "", normalize(a.label) !== normalize(b.label) ? `Auch: ${b.label}` : ""].filter(Boolean).join("\n\n");
  return {
    id: m.id,
    nodes: m.nodes.filter((n) => n.id !== drop).map((n) => n.id === keep ? { ...n, note: note || undefined, tags: [...new Set([...(a.tags ?? []), ...(b.tags ?? [])])] } : n.parent === drop ? { ...n, parent: keep } : n),
  };
}

// ---------------------------------------------------------------- Eingang (von KIs)

/** Liest Ideen aus einer Zeichnung „Ideen-Eingang …“: Textelemente bzw. Skelett-Texte, eine Idee pro Zeile. */
export function ideasFromInbox(content: DrawingContent): IdeaInput[] {
  const out: IdeaInput[] = [];
  const push = (text: unknown, cd?: Record<string, unknown>) => {
    if (typeof text !== "string") return;
    const lines = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, i) => out.push({
      text: l.slice(0, 300),
      note: i === lines.length - 1 && typeof cd?.ideaNote === "string" ? cd.ideaNote.slice(0, 8000) : undefined,
      tags: Array.isArray(cd?.ideaTags) ? (cd!.ideaTags as unknown[]).filter((t): t is string => typeof t === "string").slice(0, 10) : undefined,
      source: typeof cd?.ideaSource === "string" ? cd.ideaSource.slice(0, 40) : "Eingang",
    }));
  };
  const els = content.elements as El[];
  const containers = new Map(els.map((e) => [e.id, e]));
  for (const e of els) if (!e.isDeleted && e.type === "text") push(e.originalText ?? e.text, e.customData ?? (e.containerId ? containers.get(e.containerId)?.customData : undefined));
  for (const s of content.skeleton ?? []) {
    const sk = s as Record<string, unknown>;
    push(sk.text ?? (sk.label as { text?: string } | undefined)?.text, sk.customData as Record<string, unknown> | undefined);
  }
  return out.slice(0, 200);
}

// ---------------------------------------------------------------- Obsidian / Graphify

export const safeFile = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\p{Cc}]+/gu, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Idee";

/** Eindeutige Dateinamen (Obsidian verlinkt über den Dateinamen). */
export function fileNames(m: MindMap): Map<string, string> {
  const used = new Map<string, number>();
  const out = new Map<string, string>();
  for (const n of m.nodes) {
    const base = safeFile(n.label);
    const k = base.toLowerCase();
    const c = used.get(k) ?? 0;
    used.set(k, c + 1);
    out.set(n.id, c ? `${base} (${c + 1})` : base);
  }
  return out;
}

const yaml = (v: string) => (/^[\w äöüÄÖÜß.-]*$/.test(v) && v.trim() === v && v !== "" ? v : JSON.stringify(v));

/**
 * Obsidian-Vault als Dateien: ein Ordner pro Ast der Mitte, eine Markdown-Datei pro Idee
 * (Frontmatter mit id/Eltern/Status/Schlagwörtern, Notiz, [[Verweise]] auf Eltern, Unterpunkte und Verwandte).
 * Dazu graph.json (Knoten/Kanten im Graphify-/NetworkX-Format) und eine Startseite.
 */
export function vaultFiles(m: MindMap, links = vaultLinks(m)): { path: string; content: string }[] {
  const root = rootOf(m);
  const names = fileNames(m);
  const top = (id: string) => pathOf(m, id)[1];
  const folder = (n: MindNode) => (n.id === root.id ? "" : `${names.get(top(n.id)?.id ?? n.id)}/`);
  const kids = (id: string) => m.nodes.filter((k) => k.parent === id);
  const related = (id: string) => links.filter((l) => l.kind === "verwandt" && (l.from === id || l.to === id)).map((l) => (l.from === id ? l.to : l.from));
  const ref = (id: string) => `[[${names.get(id)}]]`;
  const files: { path: string; content: string }[] = [];
  for (const n of m.nodes) {
    const fm = [
      "---",
      `id: ${n.id}`,
      `titel: ${yaml(n.label)}`,
      n.parent ? `eltern: ${yaml(`[[${names.get(n.parent)}]]`)}` : "mitte: true",
      `status: ${n.status ?? (n.parent ? "neu" : "mitte")}`,
      n.created ? `angelegt: ${n.created}` : "",
      n.source ? `quelle: ${yaml(n.source)}` : "",
      n.tags?.length ? `tags: [${n.tags.map(yaml).join(", ")}]` : "",
      "---",
    ].filter(Boolean).join("\n");
    const body = [
      `# ${n.label}`,
      n.note ? `\n${n.note}` : "",
      n.parent ? `\nGehört zu: ${ref(n.parent)}` : "",
      kids(n.id).length ? `\n## Unterpunkte\n${kids(n.id).map((k) => `- ${ref(k.id)}`).join("\n")}` : "",
      related(n.id).length ? `\n## Verwandt\n${related(n.id).map((k) => `- ${ref(k)}`).join("\n")}` : "",
    ].filter(Boolean).join("\n");
    files.push({ path: `${folder(n)}${names.get(n.id)}.md`, content: `${fm}\n${body}\n` });
  }
  files.push({ path: "graph.json", content: JSON.stringify(graphJson(m, links), null, 1) });
  files.push({ path: "LIESMICH.md", content: `# ${root.label}\n\nErstellt von Nexus Drawing Studio (Ideen-Vault). Diesen Ordner in Obsidian als Vault öffnen.\nÄnderungen an Notizen und neue Dateien übernimmt Drawing Studio beim nächsten Abgleich.\n\n- Startseite: ${ref(root.id)}\n- Wissensgraph: graph.json (Knoten und Kanten, für Graphify und andere Graph-Werkzeuge)\n` });
  return files;
}

/** Wissensgraph im NetworkX-node-link-Format (so liest es Graphify, aber auch D3, Gephi-Importer usw.). */
export function graphJson(m: MindMap, links = vaultLinks(m)) {
  const root = rootOf(m);
  return {
    directed: false, multigraph: false,
    graph: { name: root.label, source: "nexus-drawing-studio", created: new Date().toISOString() },
    nodes: m.nodes.map((n) => ({ id: n.id, label: n.label, file_type: "idea", source_file: `${n.label}.md`, community: pathOf(m, n.id)[1]?.label ?? root.label, status: n.status ?? null, tags: n.tags ?? [], note: n.note ?? "" })),
    links: links.map((l) => ({ source: l.from, target: l.to, relation: l.kind === "ast" ? "gehört_zu" : "verwandt", confidence: l.kind === "ast" ? "EXTRACTED" : "INFERRED", weight: l.weight })),
  };
}

/** Liest eine Obsidian-Notiz (aus vaultFiles oder in Obsidian neu angelegt). */
export function parseNote(path: string, text: string): { id?: string; label: string; note: string; tags: string[]; status?: IdeaStatus; folder: string } {
  const parts = path.split("/");
  const file = parts.pop()!.replace(/\.md$/i, "");
  const folder = parts.join("/");
  let fm: Record<string, string> = {};
  let body = text.replace(/\r/g, "");
  const m = body.match(/^---\n([\s\S]*?)\n---\n?/);
  if (m) {
    fm = Object.fromEntries(m[1].split("\n").map((l) => l.match(/^([\w-]+):\s*(.*)$/)).filter((x): x is RegExpMatchArray => !!x).map((x) => [x[1], x[2].trim()]));
    body = body.slice(m[0].length);
  }
  const unq = (v?: string) => { if (!v) return v; try { return v.startsWith('"') ? (JSON.parse(v) as string) : v; } catch { return v; } };
  let label = unq(fm.titel) ?? file;
  const h = body.match(/^#\s+(.+)\n?/);
  if (h) { label = h[1].trim(); body = body.slice(h.index! + h[0].length); }
  // erzeugte Abschnitte wieder entfernen – sie werden aus dem Vault neu gebildet
  body = body.replace(/\n?Gehört zu: \[\[[^\]]*\]\]\n?/g, "\n").replace(/\n## (Unterpunkte|Verwandt)\n(- \[\[[^\]]*\]\]\n?)*/g, "\n").trim();
  const tags = (fm.tags ?? "").replace(/^\[|\]$/g, "").split(",").map((t) => unq(t.trim())!).filter(Boolean);
  const status = STATUSES.find((s) => s === fm.status);
  return { id: fm.id, label, note: body, tags: [...new Set([...tags, ...hashTags(body)])], status, folder };
}

/**
 * Übernimmt Änderungen aus dem Obsidian-Ordner: geänderte Notizen/Titel/Status/Schlagwörter
 * bekannter Ideen und neue Dateien (landen im Ast ihres Ordners bzw. werden eingeordnet).
 */
export function applyNotes(m: MindMap, notes: { path: string; text: string }[], now = new Date().toISOString()): { map: MindMap; changed: number; added: number } {
  let map: MindMap = { id: m.id, nodes: m.nodes.map((n) => ({ ...n })) };
  let changed = 0, added = 0;
  const names = fileNames(map);
  const root = rootOf(map);
  for (const f of notes) {
    if (!/\.md$/i.test(f.path) || /(^|\/)LIESMICH\.md$/i.test(f.path) || f.path.split("/").some((p) => p.startsWith("."))) continue;
    const p = parseNote(f.path, f.text);
    const known = p.id ? map.nodes.find((n) => n.id === p.id) : undefined;
    if (known) {
      const patch: Partial<MindNode> = {};
      if (p.label && p.label !== known.label) patch.label = p.label;
      if ((p.note || undefined) !== (known.note || undefined)) patch.note = p.note || undefined;
      if (p.status && known.parent !== null && p.status !== (known.status ?? "neu")) patch.status = p.status;
      if (p.tags.join(",") !== (known.tags ?? []).join(",")) patch.tags = p.tags.length ? p.tags : undefined;
      if (Object.keys(patch).length) { map = updateNode(map, known.id, patch); changed++; }
      continue;
    }
    if (map.nodes.some((n) => normalize(n.label) === normalize(p.label))) continue;
    const folderNode = p.folder ? map.nodes.find((n) => n.parent === root.id && names.get(n.id) === p.folder.split("/")[0]) : undefined;
    const text = folderNode ? `${folderNode.label} > ${p.label}` : p.label;
    const r = addIdeas(map, [{ text, note: p.note || undefined, tags: p.tags, source: "Obsidian" }], now);
    map = r.map;
    added += r.placements.filter((x) => !x.skipped).length;
  }
  return { map, changed, added };
}

/** Kurzer Text des ganzen Vaults (für „Mit KI prüfen“ und den MCP-Server). */
export function vaultOutline(m: MindMap): string {
  const root = rootOf(m);
  const lines: string[] = [`# ${root.label}`];
  const walk = (id: string, depth: number) => {
    for (const k of m.nodes.filter((n) => n.parent === id)) {
      const extra = [k.status && k.status !== "neu" ? `[${k.status}]` : "", k.tags?.length ? k.tags.map((t) => `#${t}`).join(" ") : ""].filter(Boolean).join(" ");
      lines.push(`${"  ".repeat(depth)}- ${k.label}${extra ? ` ${extra}` : ""}${k.note ? ` — ${k.note.replace(/\s+/g, " ").slice(0, 200)}` : ""}`);
      walk(k.id, depth + 1);
    }
  };
  walk(root.id, 0);
  return lines.join("\n");
}

// ---------------------------------------------------------------- Notizbuch-Funktionen (wie Obsidian, ohne Obsidian)

/** Ändert einen Knoten; eine geänderte Notiz wandert in den Verlauf (höchstens 5 frühere Fassungen). */
export function editNode(m: MindMap, id: string, patch: Partial<Omit<MindNode, "id">>, now = new Date().toISOString()): MindMap {
  return {
    id: m.id,
    nodes: m.nodes.map((n) => {
      if (n.id !== id) return n;
      const next: MindNode = { ...n, ...patch, updated: now };
      if ("note" in patch && (patch.note ?? "") !== (n.note ?? "") && n.note) {
        next.history = [{ at: n.updated ?? n.created ?? now, note: n.note.slice(0, 20000) }, ...(n.history ?? [])].slice(0, 5);
      }
      return next;
    }),
  };
}

export const NOTE_TEMPLATES: { id: string; name: string; body: (title: string, date: string) => string }[] = [
  { id: "leer", name: "Leer", body: () => "" },
  { id: "idee", name: "Idee", body: () => "## Worum geht es?\n\n## Warum lohnt es sich?\n\n## Nächster Schritt\n- [ ] \n" },
  { id: "projekt", name: "Projekt", body: (_t, d) => `## Ziel\n\n## Aufgaben\n- [ ] \n\n## Termine\n- ${d}: Start\n\n## Kosten\n\n## Verknüpft\n- [[ ]]\n` },
  { id: "besprechung", name: "Besprechung", body: (_t, d) => `Datum: ${d}\nDabei: \n\n## Themen\n- \n\n## Beschlüsse\n- \n\n## Aufgaben\n- [ ] \n` },
  { id: "lernen", name: "Lernen / Schule", body: () => "Fach: \n\n## Das Wichtigste\n- \n\n## Fragen\n- \n\n## Bis wann?\n" },
];

/** Neue Notiz (Titel + optional Ast + Vorlage). Gibt neue Map und ID zurück. */
export function newNote(m: MindMap, title: string, opts: { parent?: string; template?: string; now?: string } = {}): { map: MindMap; id: string } {
  const now = opts.now ?? new Date().toISOString();
  const t = title.trim() || "Neue Notiz";
  const existing = m.nodes.find((n) => normalize(n.label) === normalize(t) && (!opts.parent || n.parent === opts.parent));
  if (existing) return { map: m, id: existing.id };
  const parent = opts.parent && m.nodes.some((n) => n.id === opts.parent) ? opts.parent : undefined;
  const r = addIdeas(m, [{ text: t }], now);
  let map = r.map;
  let id = r.placements[r.placements.length - 1]?.nodeId ?? rootOf(map).id;
  if (parent) map = moveNode(map, id, parent);
  const tpl = NOTE_TEMPLATES.find((x) => x.id === opts.template);
  if (tpl) map = updateNode(map, id, { note: tpl.body(t, now.slice(0, 10)) || undefined });
  if (!map.nodes.some((n) => n.id === id)) id = rootOf(map).id;
  return { map, id };
}

export const DAILY_BRANCH = "Tagesnotizen";
export const dailyTitle = (d: Date) => `Tagesnotiz ${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}`;

/** Tagesnotiz von heute öffnen oder anlegen (Ast „Tagesnotizen“). */
export function dailyNote(m: MindMap, date = new Date()): { map: MindMap; id: string } {
  const root = rootOf(m);
  const title = dailyTitle(date);
  const hit = m.nodes.find((n) => n.label === title);
  if (hit) return { map: m, id: hit.id };
  let map = m;
  if (!map.nodes.some((n) => n.parent === root.id && n.label === DAILY_BRANCH)) map = addIdeas(map, [{ text: `${root.label} > ${DAILY_BRANCH}` }], date.toISOString()).map;
  const r = addIdeas(map, [{ text: `${DAILY_BRANCH} > ${title}` }], date.toISOString());
  map = r.map;
  const id = map.nodes.find((n) => n.label === title)!.id;
  map = updateNode(map, id, { note: "## Heute\n- \n\n## Ideen\n- \n\n## Erledigt\n- [ ] \n" });
  return { map, id };
}

/** Notizen, die per [[Titel]] auf diesen Knoten verweisen (Rückverweise). */
export function backlinks(m: MindMap, id: string): MindNode[] {
  const target = m.nodes.find((n) => n.id === id);
  if (!target) return [];
  const t = normalize(target.label);
  return m.nodes.filter((n) => n.id !== id && wikiLinks(n.note ?? "").some((l) => normalize(l) === t));
}

/** Suche über Titel, Notiz und Schlagwörter; Treffer im Titel zählen mehr. */
export function searchVault(m: MindMap, q: string, limit = 30): MindNode[] {
  const words = normalize(q).split(" ").filter(Boolean);
  if (!words.length) return [];
  const tagQ = q.trim().startsWith("#") ? q.trim().slice(1).toLowerCase() : null;
  return m.nodes.map((n) => {
    if (tagQ) return { n, s: (n.tags ?? []).some((t) => t.startsWith(tagQ)) ? 1 : 0 };
    const title = normalize(n.label), body = normalize(`${n.note ?? ""} ${(n.tags ?? []).join(" ")}`);
    let s = 0;
    for (const w of words) {
      if (title.startsWith(w)) s += 4; else if (title.includes(w)) s += 3; else if (body.includes(w)) s += 1; else return { n, s: 0 };
    }
    return { n, s: s + (n.pinned ? 0.5 : 0) };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.n.label.localeCompare(b.n.label, "de")).slice(0, limit).map((x) => x.n);
}

/** Alle Schlagwörter mit Anzahl (häufigste zuerst). */
export function allTags(m: MindMap): { tag: string; count: number }[] {
  const c = new Map<string, number>();
  for (const n of m.nodes) for (const t of n.tags ?? []) c.set(t, (c.get(t) ?? 0) + 1);
  return [...c.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "de"));
}

/** Sammlungen = Äste an der Mitte mit Anzahl aller Unterpunkte. */
export function collections(m: MindMap): { node: MindNode; count: number }[] {
  const root = rootOf(m);
  return m.nodes.filter((n) => n.parent === root.id).map((node) => ({ node, count: descendants(m, node.id).size }))
    .sort((a, b) => b.count - a.count || a.node.label.localeCompare(b.node.label, "de"));
}

/** Zuletzt geändert (Verlauf). */
export function recent(m: MindMap, limit = 12): MindNode[] {
  return m.nodes.filter((n) => n.parent !== null && (n.updated || n.created)).sort((a, b) => (b.updated ?? b.created ?? "").localeCompare(a.updated ?? a.created ?? "")).slice(0, limit);
}

// ---------------------------------------------------------------- Automatisch eintragen

export interface SourceProject { id: string; name: string; }
export interface SourceHandoff { id: string; project: string; task: string; done?: string | null; next?: string | null; status: string; from_agent?: string; created_at?: string; }
export interface SourceMindmap { docId: string; title: string; map: MindMap; }

const statusFromHandoff = (s: string): IdeaStatus => (s === "erledigt" ? "erledigt" : s === "übernommen" ? "in Arbeit" : "neu");

/**
 * Trägt Nexus-Projekte, Übergaben zwischen KIs und Mindmaps aus anderen Zeichnungen in den Vault ein.
 * Jeder übernommene Knoten merkt sich seine Herkunft (source), so wird nichts doppelt angelegt;
 * bei Übergaben wird der Status nachgezogen. Von Hand geänderte Titel/Notizen bleiben.
 */
export function importSources(m: MindMap, src: { projects?: SourceProject[]; handoffs?: SourceHandoff[]; mindmaps?: SourceMindmap[] }, now = new Date().toISOString()): { map: MindMap; added: number; updated: number } {
  const map: MindMap = { id: m.id, nodes: m.nodes.map((n) => ({ ...n })) };
  const root = rootOf(map);
  let added = 0, updated = 0, k = 0;
  const bySource = new Map(map.nodes.filter((n) => n.source).map((n) => [n.source!, n]));
  const branch = (label: string, parent = root.id) => {
    let b = map.nodes.find((n) => n.parent === parent && normalize(n.label) === normalize(label));
    if (!b) { b = { id: `s${Date.now().toString(36)}${(k++).toString(36)}`, label, parent, created: now }; map.nodes.push(b); }
    return b.id;
  };
  const put = (source: string, label: string, parent: string, extra: Partial<MindNode> = {}) => {
    const hit = bySource.get(source);
    if (hit) return hit;
    const n: MindNode = { id: `s${Date.now().toString(36)}${(k++).toString(36)}${Math.random().toString(36).slice(2, 5)}`, label: label.slice(0, 200), parent, created: now, status: "neu", source, ...extra };
    map.nodes.push(n);
    bySource.set(source, n);
    added++;
    return n;
  };
  if (src.projects?.length) {
    const b = branch("Nexus-Projekte");
    for (const p of src.projects) put(`projekt:${p.id}`, p.name, b);
  }
  if (src.handoffs?.length) {
    const b = branch("Übergaben");
    for (const h of src.handoffs) {
      const note = [h.done ? `**Erledigt:** ${h.done}` : "", h.next ? `**Als Nächstes:** ${h.next}` : "", `Projekt: ${h.project}${h.from_agent ? ` · von ${h.from_agent}` : ""}`].filter(Boolean).join("\n\n");
      const before = added;
      const st = statusFromHandoff(h.status);
      const n = put(`übergabe:${h.id}`, h.task.split("\n")[0], b, { note, status: st });
      if (added === before && n.status !== st) { n.status = st; n.updated = now; updated++; }
    }
  }
  for (const mm of src.mindmaps ?? []) {
    if (mm.map.id === map.id) continue;
    const mroot = rootOf(mm.map);
    const top = put(`mindmap:${mm.docId}:${mroot.id}`, mroot.label, branch("Mindmaps"));
    const walk = (id: string, parent: string) => {
      for (const c of mm.map.nodes.filter((n) => n.parent === id)) {
        const n = put(`mindmap:${mm.docId}:${c.id}`, c.label, parent, c.note ? { note: c.note } : {});
        walk(c.id, n.id);
      }
    };
    walk(mroot.id, top.id);
  }
  return { map, added, updated };
}

/** Alle Mindmaps (außer dem Vault) aus den Elementen einer Zeichnung. */
export function mindmapsIn(elements: readonly RawElement[]): MindMap[] {
  const ids = new Set<string>();
  for (const e of elements as El[]) {
    const id = e.customData?.[MINDMAP_META];
    if (!e.isDeleted && typeof id === "string" && id !== VAULT_MAP_ID) ids.add(id);
  }
  return [...ids].map((id) => vaultFromElements(elements, id)).filter((x): x is MindMap => !!x && x.nodes.length > 1);
}

/** Link, mit dem jede App/KI eine Idee in den Vault legen kann (öffnet Drawing Studio). */
export function addIdeaLink(base: string, idea: { text: string; note?: string; from?: string }): string {
  const q = new URLSearchParams({ add: idea.text.slice(0, 300) });
  if (idea.note) q.set("note", idea.note.slice(0, 2000));
  if (idea.from) q.set("from", idea.from.slice(0, 40));
  return `${base.replace(/#.*$/, "")}#/vault?${q.toString()}`;
}

export function parseAddLink(hash: string): IdeaInput | null {
  const i = hash.indexOf("?");
  if (!hash.startsWith("#/vault") || i < 0) return null;
  const q = new URLSearchParams(hash.slice(i + 1));
  const text = q.get("add")?.trim();
  if (!text) return null;
  return { text: text.slice(0, 300), note: q.get("note")?.slice(0, 2000) || undefined, source: q.get("from")?.slice(0, 40) || "Link" };
}
