// Wissensgraph nach dem Vorbild von Graphify (github.com/Graphify-Labs/graphify), direkt im Ideen-Vault:
//  - Kanten mit Herkunft: EXTRACTED (Ast, [[Verweis]], Import im Code), INFERRED (ähnliche Wörter, gleiche
//    Schlagwörter), AMBIGUOUS (schwache Ähnlichkeit) – man sieht immer, was gefunden und was vermutet ist
//  - Gruppen (Communities) per Louvain-Verfahren (Graphify nutzt Leiden, beide maximieren die Modularität)
//  - „God Nodes“ (am stärksten vernetzt), überraschende Verbindungen mit Begründung, vorgeschlagene Fragen
//  - Abfragen: query (Frage an den Graphen), path (kürzester Weg), explain (Knoten erklären)
//  - Dateien und Code einlesen (Markdown/Text als Notiz, Code: Klassen, Funktionen, Importe)
//  - Bericht (GRAPH_REPORT.md), graph.json und Wiki (index.md + Artikel pro Gruppe)
// Läuft komplett lokal im Browser, ohne KI-Kosten.

import { normalize, rootOf, similarity, tokens, type MindMap, type MindNode } from "./mindmap.ts";
import { addIdeas, pathOf, safeFile, searchVault, wikiLinks, type IdeaInput } from "./vault.ts";

export type Confidence = "EXTRACTED" | "INFERRED" | "AMBIGUOUS";
export type Relation = "gehört_zu" | "verweist_auf" | "importiert" | "gleiches_schlagwort" | "ähnlich";
export interface GEdge { from: string; to: string; relation: Relation; confidence: Confidence; weight: number; why: string; }
export interface Graph { nodes: MindNode[]; edges: GEdge[]; rootId: string; }

const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function buildGraph(m: MindMap): Graph {
  const root = rootOf(m);
  const edges: GEdge[] = [];
  const seen = new Set<string>();
  const push = (e: GEdge) => { const k = key(e.from, e.to); if (e.from === e.to || seen.has(k)) return; seen.add(k); edges.push(e); };
  const byLabel = new Map(m.nodes.map((n) => [normalize(n.label), n]));
  const label = (id: string) => m.nodes.find((n) => n.id === id)?.label ?? "";
  for (const n of m.nodes) if (n.parent) push({ from: n.parent, to: n.id, relation: "gehört_zu", confidence: "EXTRACTED", weight: 1, why: `„${n.label}“ steht unter „${label(n.parent)}“` });
  for (const n of m.nodes) {
    const note = n.note ?? "";
    const imports = new Set((note.match(/^Importiert:.*$/m)?.[0] ?? "").match(/\[\[([^\]]+)\]\]/g)?.map((x) => x.slice(2, -2)) ?? []);
    for (const ref of wikiLinks(note)) {
      const t = byLabel.get(normalize(ref));
      if (t) push({ from: n.id, to: t.id, relation: imports.has(ref) ? "importiert" : "verweist_auf", confidence: "EXTRACTED", weight: 3, why: imports.has(ref) ? `„${n.label}“ importiert „${t.label}“` : `„${n.label}“ verweist auf „${t.label}“` });
    }
  }
  const ideas = m.nodes.filter((n) => n.id !== root.id);
  for (let i = 0; i < ideas.length; i++) for (let j = i + 1; j < ideas.length; j++) {
    const a = ideas[i], b = ideas[j];
    if (seen.has(key(a.id, b.id))) continue;
    const shared = (a.tags ?? []).filter((t) => (b.tags ?? []).includes(t));
    if (shared.length) { push({ from: a.id, to: b.id, relation: "gleiches_schlagwort", confidence: "INFERRED", weight: 1 + shared.length, why: `beide mit #${shared.join(", #")}` }); continue; }
    const s = similarity(`${a.label} ${a.note ?? ""}`, `${b.label} ${b.note ?? ""}`);
    if (s >= 1.5) {
      const common = tokens(a.label + " " + (a.note ?? "")).filter((t) => tokens(b.label + " " + (b.note ?? "")).includes(t)).slice(0, 3);
      push({ from: a.id, to: b.id, relation: "ähnlich", confidence: s >= 3 ? "INFERRED" : "AMBIGUOUS", weight: Math.round(s * 10) / 10, why: common.length ? `gemeinsame Wörter: ${common.join(", ")}` : "ähnliche Wörter" });
    }
  }
  return { nodes: m.nodes, edges, rootId: root.id };
}

// ---------------------------------------------------------------- Gruppen (Louvain)

/** Gruppen per Louvain (Modularität, mehrere Ebenen). Die Mitte wird ausgelassen, sonst wäre alles eine Gruppe. */
export function communities(g: Graph): Map<string, number> {
  const ids = g.nodes.map((n) => n.id).filter((id) => id !== g.rootId);
  const adj = new Map<string, Map<string, number>>(ids.map((id) => [id, new Map()]));
  for (const e of g.edges) {
    if (e.from === g.rootId || e.to === g.rootId) continue;
    const w = e.confidence === "AMBIGUOUS" ? e.weight * 0.3 : e.weight;
    adj.get(e.from)?.set(e.to, (adj.get(e.from)!.get(e.to) ?? 0) + w);
    adj.get(e.to)?.set(e.from, (adj.get(e.to)!.get(e.from) ?? 0) + w);
  }
  // Louvain auf einem gewichteten Graphen; Ergebnis: Knoten → Gruppe
  let members = new Map<string, string[]>(ids.map((id) => [id, [id]])); // Superknoten → Originalknoten
  let graph = adj;
  for (let level = 0; level < 6; level++) {
    const nodes = [...graph.keys()].sort();
    const deg = new Map(nodes.map((n) => [n, [...graph.get(n)!.values()].reduce((a, b) => a + b, 0)]));
    const m2 = [...deg.values()].reduce((a, b) => a + b, 0) || 1;
    const comm = new Map(nodes.map((n) => [n, n]));
    const tot = new Map(nodes.map((n) => [n, deg.get(n)!]));
    let moved = true, rounds = 0, anyMove = false;
    while (moved && rounds++ < 20) {
      moved = false;
      for (const n of nodes) {
        const cur = comm.get(n)!;
        const kn = deg.get(n)!;
        const links = new Map<string, number>();
        for (const [nb, w] of graph.get(n)!) if (nb !== n) links.set(comm.get(nb)!, (links.get(comm.get(nb)!) ?? 0) + w);
        tot.set(cur, tot.get(cur)! - kn);
        let best = cur, bestGain = (links.get(cur) ?? 0) - (tot.get(cur)! * kn) / m2;
        for (const [c, w] of [...links.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
          const gain = w - (tot.get(c)! * kn) / m2;
          if (gain > bestGain + 1e-9) { best = c; bestGain = gain; }
        }
        tot.set(best, tot.get(best)! + kn);
        if (best !== cur) { comm.set(n, best); moved = true; anyMove = true; }
      }
    }
    if (!anyMove) break;
    // Gruppen zu Superknoten zusammenfassen
    const next = new Map<string, Map<string, number>>();
    const nextMembers = new Map<string, string[]>();
    for (const n of nodes) {
      const c = comm.get(n)!;
      if (!next.has(c)) { next.set(c, new Map()); nextMembers.set(c, []); }
      nextMembers.get(c)!.push(...members.get(n)!);
      for (const [nb, w] of graph.get(n)!) { const cn = comm.get(nb)!; next.get(c)!.set(cn, (next.get(c)!.get(cn) ?? 0) + w); }
    }
    graph = next;
    members = nextMembers;
  }
  // Nummern nach Größe vergeben (0 = größte Gruppe)
  const groups = [...members.values()].sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  const out = new Map<string, number>();
  groups.forEach((ms, i) => ms.forEach((id) => out.set(id, i)));
  out.set(g.rootId, -1);
  return out;
}

/** Name einer Gruppe: der am stärksten vernetzte Knoten darin. */
export function communityNames(g: Graph, comm: Map<string, number>): Map<number, string> {
  const deg = degrees(g);
  const best = new Map<number, MindNode>();
  for (const n of g.nodes) {
    const c = comm.get(n.id);
    if (c === undefined || c < 0) continue;
    const b = best.get(c);
    if (!b || (deg.get(n.id) ?? 0) > (deg.get(b.id) ?? 0)) best.set(c, n);
  }
  return new Map([...best.entries()].map(([c, n]) => [c, n.label]));
}

export function degrees(g: Graph): Map<string, number> {
  const d = new Map<string, number>(g.nodes.map((n) => [n.id, 0]));
  for (const e of g.edges) { if (e.from === g.rootId || e.to === g.rootId) continue; d.set(e.from, (d.get(e.from) ?? 0) + 1); d.set(e.to, (d.get(e.to) ?? 0) + 1); }
  return d;
}

// ---------------------------------------------------------------- Auswertung

export function godNodes(g: Graph, n = 5): { node: MindNode; degree: number }[] {
  const d = degrees(g);
  return g.nodes.filter((x) => x.id !== g.rootId).map((node) => ({ node, degree: d.get(node.id) ?? 0 })).filter((x) => x.degree > 0)
    .sort((a, b) => b.degree - a.degree || a.node.label.localeCompare(b.node.label, "de")).slice(0, n);
}

/** Überraschende Verbindungen: Kanten zwischen verschiedenen Gruppen/Ästen, stärker wenn die Herkunft verschieden ist. */
export function surprising(g: Graph, comm: Map<string, number>, m: MindMap, n = 6): { edge: GEdge; score: number; why: string }[] {
  const top = (id: string) => pathOf(m, id)[1]?.id;
  const kind = (id: string) => (m.nodes.find((x) => x.id === id)?.source ?? "notiz").split(":")[0];
  const lbl = (id: string) => m.nodes.find((x) => x.id === id)?.label ?? "";
  return g.edges.filter((e) => e.relation !== "gehört_zu" && e.from !== g.rootId && e.to !== g.rootId)
    .map((e) => {
      const crossComm = comm.get(e.from) !== comm.get(e.to);
      const crossBranch = top(e.from) !== top(e.to);
      const crossKind = kind(e.from) !== kind(e.to);
      const score = e.weight * (crossComm ? 2 : 0.5) * (crossBranch ? 1.5 : 1) * (crossKind ? 1.5 : 1) * (e.confidence === "AMBIGUOUS" ? 0.5 : 1);
      const where = crossBranch ? `verbindet die Bereiche „${lbl(top(e.from) ?? e.from)}“ und „${lbl(top(e.to) ?? e.to)}“` : "innerhalb eines Bereichs";
      return { edge: e, score, why: `${e.why}; ${where} (${e.confidence})` };
    })
    .filter((x) => x.score >= 2).sort((a, b) => b.score - a.score).slice(0, n);
}

export function suggestedQuestions(g: Graph, comm: Map<string, number>, m: MindMap): string[] {
  const out: string[] = [];
  const gods = godNodes(g, 3);
  const sur = surprising(g, comm, m, 3);
  const lbl = (id: string) => m.nodes.find((x) => x.id === id)?.label ?? "";
  for (const s of sur) out.push(`Was verbindet „${lbl(s.edge.from)}“ mit „${lbl(s.edge.to)}“?`);
  for (const x of gods) out.push(`Was hängt alles an „${x.node.label}“?`);
  const d = degrees(g);
  const lonely = m.nodes.filter((n) => n.parent && (d.get(n.id) ?? 0) <= 1 && !m.nodes.some((k) => k.parent === n.id)).slice(0, 2);
  for (const n of lonely) out.push(`Womit hängt „${n.label}“ zusammen?`);
  return [...new Set(out)].slice(0, 7);
}

// ---------------------------------------------------------------- Abfragen

function neighbors(g: Graph, id: string, skipRoot = true) {
  return g.edges.filter((e) => (e.from === id || e.to === id) && (!skipRoot || (e.from !== g.rootId && e.to !== g.rootId)))
    .map((e) => ({ id: e.from === id ? e.to : e.from, edge: e }));
}

/** Kürzester Weg (erst ohne die Mitte, sonst mit ihr). Liefert Knoten-IDs und Kanten. */
export function shortestPath(g: Graph, a: string, b: string): { nodes: string[]; edges: GEdge[] } | null {
  for (const skipRoot of [true, false]) {
    const prev = new Map<string, { id: string; edge: GEdge } | null>([[a, null]]);
    const queue = [a];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === b) break;
      for (const nb of neighbors(g, cur, skipRoot)) if (!prev.has(nb.id)) { prev.set(nb.id, { id: cur, edge: nb.edge }); queue.push(nb.id); }
    }
    if (prev.has(b)) {
      const nodes: string[] = [], edges: GEdge[] = [];
      let cur: string | undefined = b;
      while (cur) { nodes.unshift(cur); const p = prev.get(cur); if (p) edges.unshift(p.edge); cur = p?.id; }
      return { nodes, edges };
    }
  }
  return null;
}

export interface Answer { title: string; lines: string[]; nodes: string[]; }

export function explain(g: Graph, m: MindMap, id: string, comm?: Map<string, number>, names?: Map<number, string>): Answer {
  const n = m.nodes.find((x) => x.id === id);
  if (!n) return { title: "Nicht gefunden", lines: [], nodes: [] };
  const nb = neighbors(g, id, false);
  const lines = [
    `${pathOf(m, id).map((x) => x.label).join(" › ")}${comm && names && (comm.get(id) ?? -1) >= 0 ? ` · Gruppe „${names.get(comm.get(id)!)}“` : ""}`,
    ...(n.note ? [n.note.replace(/\s+/g, " ").slice(0, 240)] : []),
    ...nb.sort((x, y) => y.edge.weight - x.edge.weight).slice(0, 15).map((x) => `${x.edge.relation.replace("_", " ")} → ${m.nodes.find((k) => k.id === x.id)?.label} (${x.edge.confidence}: ${x.edge.why})`),
  ];
  return { title: `Erklärung: ${n.label}`, lines, nodes: [id, ...nb.map((x) => x.id)] };
}

/** Frage an den Graphen: Startknoten per Suche, dann Nachbarn; „X und Y“ → Weg zwischen beiden. */
export function query(g: Graph, m: MindMap, question: string): Answer {
  const q = question.replace(/[?„“"]/g, " ");
  const pair = q.match(/(?:zwischen|verbindet)\s+(.+?)\s+(?:und|mit)\s+(.+)$/i);
  if (pair) {
    const a = searchVault(m, pair[1].trim(), 1)[0], b = searchVault(m, pair[2].trim(), 1)[0];
    if (a && b) {
      const p = shortestPath(g, a.id, b.id);
      if (p) return { title: `Weg von „${a.label}“ zu „${b.label}“`, nodes: p.nodes, lines: p.edges.map((e) => `${m.nodes.find((k) => k.id === e.from)?.label} —${e.relation.replace("_", " ")}→ ${m.nodes.find((k) => k.id === e.to)?.label} (${e.confidence})`) };
      return { title: `Kein Weg zwischen „${a.label}“ und „${b.label}“`, nodes: [a.id, b.id], lines: ["Die beiden hängen nicht zusammen. Verknüpfe sie mit [[…]] in einer Notiz."] };
    }
  }
  const words = tokens(q).filter((w) => !["was", "wie", "welche", "welcher", "alles", "haengt", "zusammen", "womit", "wer", "gibt"].includes(w));
  const seeds = new Map<string, number>();
  for (const w of words) for (const [i, n] of searchVault(m, w, 6).entries()) seeds.set(n.id, (seeds.get(n.id) ?? 0) + (6 - i));
  const top = [...seeds.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([id]) => id);
  if (!top.length) return { title: "Nichts gefunden", nodes: [], lines: ["Keine Notiz passt zu den Wörtern der Frage."] };
  const found = new Set(top);
  const lines: string[] = [];
  for (const id of top) {
    const n = m.nodes.find((k) => k.id === id)!;
    const nb = neighbors(g, id).sort((a, b) => b.edge.weight - a.edge.weight).slice(0, 6);
    nb.forEach((x) => found.add(x.id));
    lines.push(`„${n.label}“: ${nb.map((x) => `${m.nodes.find((k) => k.id === x.id)?.label} (${x.edge.relation.replace("_", " ")})`).join(", ") || "keine Verbindungen"}`);
  }
  return { title: `Antwort aus dem Graphen (${found.size} Knoten)`, nodes: [...found], lines };
}

// ---------------------------------------------------------------- Bericht, graph.json, Wiki

export function graphReport(m: MindMap, g = buildGraph(m)): string {
  const comm = communities(g), names = communityNames(g, comm);
  const lbl = (id: string) => m.nodes.find((x) => x.id === id)?.label ?? "";
  const count = (c: Confidence) => g.edges.filter((e) => e.confidence === c).length;
  const groups = [...names.entries()].sort((a, b) => a[0] - b[0]);
  return [
    `# Graph-Bericht: ${rootOf(m).label}`,
    "",
    `${m.nodes.length} Knoten, ${g.edges.length} Kanten (${count("EXTRACTED")} gefunden, ${count("INFERRED")} vermutet, ${count("AMBIGUOUS")} unsicher), ${groups.length} Gruppen.`,
    "",
    "## God Nodes (am stärksten vernetzt)",
    ...godNodes(g).map((x) => `- **${x.node.label}** – ${x.degree} Verbindungen`),
    "",
    "## Überraschende Verbindungen",
    ...surprising(g, comm, m).map((s) => `- ${lbl(s.edge.from)} ↔ ${lbl(s.edge.to)}: ${s.why}`),
    "",
    "## Gruppen",
    ...groups.map(([c, name]) => `- **${name}**: ${g.nodes.filter((n) => comm.get(n.id) === c).map((n) => n.label).slice(0, 12).join(", ")}`),
    "",
    "## Vorgeschlagene Fragen",
    ...suggestedQuestions(g, comm, m).map((q) => `- ${q}`),
    "",
  ].join("\n");
}

/** graph.json (NetworkX node-link, Felder wie bei Graphify: relation, confidence, community). */
export function graphifyJson(m: MindMap, g = buildGraph(m)) {
  const comm = communities(g);
  return {
    directed: false, multigraph: false,
    graph: { name: rootOf(m).label, source: "nexus-drawing-studio" },
    nodes: g.nodes.map((n) => ({ id: n.id, label: n.label, community: comm.get(n.id) ?? -1, file_type: (n.source ?? "notiz").split(":")[0], tags: n.tags ?? [], status: n.status ?? null })),
    links: g.edges.map((e) => ({ source: e.from, target: e.to, relation: e.relation, confidence: e.confidence, weight: e.weight, why: e.why })),
  };
}

/** Wiki wie Graphify --wiki: index.md + ein Artikel pro Gruppe. */
export function wikiFiles(m: MindMap, g = buildGraph(m)): { path: string; content: string }[] {
  const comm = communities(g), names = communityNames(g, comm);
  const files = [...names.entries()].sort((a, b) => a[0] - b[0]).map(([c, name]) => {
    const ns = g.nodes.filter((n) => comm.get(n.id) === c);
    const body = ns.map((n) => `## ${n.label}\n${n.note ? `${n.note}\n` : ""}${g.edges.filter((e) => (e.from === n.id || e.to === n.id) && e.relation !== "gehört_zu").slice(0, 8).map((e) => `- ${e.relation.replace("_", " ")}: ${m.nodes.find((k) => k.id === (e.from === n.id ? e.to : e.from))?.label} (${e.confidence})`).join("\n")}`).join("\n\n");
    return { path: `wiki/${safeFile(name)}.md`, content: `# ${name}\n\n${body}\n` };
  });
  const index = `# ${rootOf(m).label} – Wiki\n\n${files.map((f) => `- [${f.path.slice(5, -3)}](${encodeURI(f.path.slice(5))})`).join("\n")}\n`;
  return [{ path: "wiki/index.md", content: index }, ...files];
}

// ---------------------------------------------------------------- Dateien und Code

const CODE_EXT = /\.(py|ts|tsx|js|jsx|mjs|go|rs|java|c|cc|cpp|h|hpp|rb|cs|kt|scala|php|swift)$/i;
export const isCode = (name: string) => CODE_EXT.test(name);
export const isText = (name: string) => /\.(md|markdown|txt|rst|csv|json|ya?ml|html?)$/i.test(name);

/** Code ohne KI auslesen (Muster statt Syntaxbaum): Klassen, Funktionen, Importe. */
export function extractCode(name: string, text: string): { classes: string[]; functions: string[]; imports: string[] } {
  const src = text.slice(0, 400_000);
  const pick = (re: RegExp, g = 1) => [...new Set([...src.matchAll(re)].map((x) => x[g]).filter(Boolean))];
  const classes = pick(/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?(?:public\s+|private\s+)?(?:class|interface|struct|trait|enum|type)\s+([A-Za-z_][\w]*)/gm);
  const functions = [
    ...pick(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([A-Za-z_$][\w$]*)/gm),
    ...pick(/^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/gm),
    ...pick(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/gm),
    ...pick(/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/gm),
    ...pick(/^\s*(?:pub\s+)?fn\s+([A-Za-z_]\w*)/gm),
  ];
  const imports = [
    ...pick(/^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm),
    ...pick(/require\(\s*['"]([^'"]+)['"]\s*\)/g),
    ...pick(/^\s*from\s+([\w.]+)\s+import/gm),
    ...pick(/^\s*import\s+([\w.]+)\s*$/gm),
    ...pick(/^\s*use\s+([\w:]+)/gm),
    ...pick(/^\s*#include\s+[<"]([^>"]+)[>"]/gm),
  ];
  void name;
  return { classes: classes.slice(0, 40), functions: [...new Set(functions)].slice(0, 60), imports: imports.slice(0, 60) };
}

const baseName = (p: string) => p.split(/[\\/]/).pop()!;
const stemOf = (p: string) => baseName(p).replace(/\.[^.]+$/, "");

/**
 * Dateien in den Vault: Text/Markdown als Notiz, Code als Datei-Knoten mit Klassen/Funktionen als Unterpunkte
 * und Importen als [[Verweise]] auf andere eingelesene Dateien. Alles unter „Dateien“.
 */
export function addFiles(m: MindMap, files: { path: string; text: string }[], now = new Date().toISOString()): { map: MindMap; added: number } {
  const root = rootOf(m);
  let map = m;
  let added = 0;
  const stems = new Map(files.map((f) => [stemOf(f.path).toLowerCase(), baseName(f.path)]));
  const ideas: IdeaInput[] = [];
  for (const f of files) {
    const name = baseName(f.path);
    if (isCode(name)) {
      const c = extractCode(name, f.text);
      const local = c.imports.map((i) => stems.get(stemOf(i).toLowerCase())).filter((x): x is string => !!x && x !== name);
      const note = [
        `Datei: \`${f.path}\``,
        local.length ? `Importiert: ${local.map((x) => `[[${x}]]`).join(", ")}` : "",
        c.imports.length ? `Abhängigkeiten: ${c.imports.slice(0, 20).join(", ")}` : "",
        c.classes.length ? `Klassen/Typen: ${c.classes.join(", ")}` : "",
        c.functions.length ? `Funktionen: ${c.functions.slice(0, 30).join(", ")}` : "",
      ].filter(Boolean).join("\n\n");
      ideas.push({ text: `${root.label} > Dateien > ${name}`, note, tags: ["code"], source: `datei:${f.path}` });
      for (const k of c.classes.slice(0, 15)) ideas.push({ text: `Dateien > ${name} > ${k}`, tags: ["code"], source: `datei:${f.path}#${k}` });
    } else if (isText(name)) {
      const h = f.text.match(/^#\s+(.+)$/m)?.[1]?.trim();
      ideas.push({ text: `${root.label} > Dateien > ${h ?? stemOf(name)}`, note: f.text.slice(0, 20000), source: `datei:${f.path}` });
    }
  }
  for (const i of ideas) {
    if (map.nodes.some((n) => n.source === i.source)) continue;
    const r = addIdeas(map, [i], now);
    map = r.map;
    const p = r.placements.filter((x) => !x.skipped);
    const last = p[p.length - 1];
    if (last?.nodeId) { map = { id: map.id, nodes: map.nodes.map((n) => (n.id === last.nodeId ? { ...n, source: i.source } : n)) }; added++; }
  }
  return { map, added };
}
