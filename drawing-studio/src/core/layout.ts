// Automatische Anordnung von Diagrammen (ohne DOM, auch im MCP-Server nutzbar).
// Modi:
//  - "down" / "right": geschichtetes Layout (Flowcharts, Prozesse, Architektur, Datenfluss).
//    Rang = längster Weg von einer Wurzel; Reihenfolge je Rang per Baryzentrum-Heuristik
//    (weniger Kreuzungen); Zyklen werden erkannt und für die Rangbildung ignoriert.
//  - "tree": Baum von oben nach unten, Kinder zentriert unter dem Elternknoten (Organigramme, Entscheidungsbäume).
//  - "mindmap": Wurzel in der Mitte, Äste abwechselnd links und rechts.

export type LayoutMode = "down" | "right" | "tree" | "mindmap";

export interface LayoutNode { id: string; width: number; height: number; }
export interface LayoutEdge { from: string; to: string; }
export interface LayoutOptions { mode?: LayoutMode; gapX?: number; gapY?: number; origin?: { x: number; y: number }; }
export type Positions = Map<string, { x: number; y: number }>;

export function layoutGraph(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], opts: LayoutOptions = {}): Positions {
  const mode = opts.mode ?? "down";
  const gapX = opts.gapX ?? 60;
  const gapY = opts.gapY ?? 70;
  const origin = opts.origin ?? { x: 0, y: 0 };
  const ids = new Set(nodes.map((n) => n.id));
  const es = edges.filter((e) => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
  if (!nodes.length) return new Map();
  if (mode === "tree") return treeLayout(nodes, es, gapX, gapY, origin, false);
  if (mode === "mindmap") return mindmapLayout(nodes, es, gapX, gapY, origin);
  return layered(nodes, es, gapX, gapY, origin, mode === "right");
}

/** Kanten, die Zyklen schließen, per DFS entfernen (für Rangbildung). */
function acyclic(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[]): LayoutEdge[] {
  const out = new Map<string, LayoutEdge[]>();
  for (const e of edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e);
  const state = new Map<string, number>(); // 1 = auf dem Stapel, 2 = fertig
  const keep: LayoutEdge[] = [];
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
  const starts = [...nodes].sort((a, b) => (indeg.get(a.id)! - indeg.get(b.id)!));
  const visit = (id: string) => {
    // iterativ, damit große Diagramme keinen Stack-Overflow auslösen
    const stack: [string, number][] = [[id, 0]];
    state.set(id, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top[0]) ?? [];
      if (top[1] >= list.length) { state.set(top[0], 2); stack.pop(); continue; }
      const e = list[top[1]++];
      const s = state.get(e.to);
      if (s === 1) continue; // Rückkante → Zyklus, ignorieren
      keep.push(e);
      if (!s) { state.set(e.to, 1); stack.push([e.to, 0]); }
    }
  };
  for (const n of starts) if (!state.get(n.id)) visit(n.id);
  return keep;
}

function ranks(nodes: readonly LayoutNode[], dag: readonly LayoutEdge[]): Map<string, number> {
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  const out = new Map<string, string[]>();
  for (const e of dag) { indeg.set(e.to, indeg.get(e.to)! + 1); (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e.to); }
  const rank = new Map(nodes.map((n) => [n.id, 0]));
  const queue = nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const left = new Map(indeg);
  while (queue.length) {
    const id = queue.shift()!;
    for (const t of out.get(id) ?? []) {
      rank.set(t, Math.max(rank.get(t)!, rank.get(id)! + 1));
      left.set(t, left.get(t)! - 1);
      if (left.get(t) === 0) queue.push(t);
    }
  }
  return rank;
}

function layered(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], gapX: number, gapY: number, origin: { x: number; y: number }, horizontal: boolean): Positions {
  const dag = acyclic(nodes, edges);
  const rank = ranks(nodes, dag);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const layers: string[][] = [];
  for (const n of nodes) (layers[rank.get(n.id)!] ??= []).push(n.id);
  for (let i = 0; i < layers.length; i++) layers[i] ??= [];
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const e of dag) { (preds.get(e.to) ?? preds.set(e.to, []).get(e.to)!).push(e.from); (succs.get(e.from) ?? succs.set(e.from, []).get(e.from)!).push(e.to); }
  // Baryzentrum: zwei Durchläufe nach unten und oben
  const pos = new Map<string, number>();
  const setPos = () => layers.forEach((l) => l.forEach((id, i) => pos.set(id, i)));
  setPos();
  const bary = (id: string, ref: Map<string, string[]>) => {
    const r = ref.get(id);
    if (!r?.length) return pos.get(id)!;
    return r.reduce((s, x) => s + pos.get(x)!, 0) / r.length;
  };
  for (let pass = 0; pass < 4; pass++) {
    const down = pass % 2 === 0;
    const seq = down ? layers.slice(1) : layers.slice(0, -1).reverse();
    for (const l of seq) { l.sort((a, b) => bary(a, down ? preds : succs) - bary(b, down ? preds : succs)); l.forEach((id, i) => pos.set(id, i)); }
  }
  const result: Positions = new Map();
  // Ausdehnung je Rang (Hauptachse) und Breite je Rang (Querachse)
  const mainSize = layers.map((l) => Math.max(0, ...l.map((id) => (horizontal ? byId.get(id)!.width : byId.get(id)!.height))));
  const crossSize = layers.map((l) => l.reduce((s, id) => s + (horizontal ? byId.get(id)!.height : byId.get(id)!.width), 0) + Math.max(0, l.length - 1) * (horizontal ? gapY : gapX));
  const maxCross = Math.max(...crossSize);
  let main = horizontal ? origin.x : origin.y;
  layers.forEach((l, i) => {
    let cross = (horizontal ? origin.y : origin.x) + (maxCross - crossSize[i]) / 2;
    for (const id of l) {
      const n = byId.get(id)!;
      const mainOff = (mainSize[i] - (horizontal ? n.width : n.height)) / 2;
      if (horizontal) { result.set(id, { x: main + mainOff, y: cross }); cross += n.height + gapY; }
      else { result.set(id, { x: cross, y: main + mainOff }); cross += n.width + gapX; }
    }
    main += mainSize[i] + (horizontal ? gapX * 1.5 : gapY);
  });
  return result;
}

/** Spannbaum (BFS) mit eindeutigen Eltern; mehrere Wurzeln werden nebeneinander gelegt. */
function spanningTree(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[]) {
  const children = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  const indeg = new Map(nodes.map((n) => [n.id, 0]));
  for (const e of edges) indeg.set(e.to, indeg.get(e.to)! + 1);
  const parent = new Map<string, string>();
  const roots: string[] = [];
  const seen = new Set<string>();
  const out = new Map<string, string[]>();
  for (const e of edges) (out.get(e.from) ?? out.set(e.from, []).get(e.from)!).push(e.to);
  const order = [...nodes].sort((a, b) => indeg.get(a.id)! - indeg.get(b.id)!);
  for (const n of order) {
    if (seen.has(n.id)) continue;
    roots.push(n.id);
    seen.add(n.id);
    const q = [n.id];
    while (q.length) {
      const id = q.shift()!;
      for (const t of out.get(id) ?? []) if (!seen.has(t)) { seen.add(t); parent.set(t, id); children.get(id)!.push(t); q.push(t); }
    }
  }
  return { roots, children, parent };
}

function treeLayout(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], gapX: number, gapY: number, origin: { x: number; y: number }, horizontal: boolean): Positions {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { roots, children } = spanningTree(nodes, edges);
  const cross = (id: string) => (horizontal ? byId.get(id)!.height : byId.get(id)!.width);
  const mainSz = (id: string) => (horizontal ? byId.get(id)!.width : byId.get(id)!.height);
  const span = new Map<string, number>();
  const measure = (id: string): number => {
    const kids = children.get(id)!;
    const own = cross(id);
    const sum = kids.reduce((s, k) => s + measure(k), 0) + Math.max(0, kids.length - 1) * gapX;
    const v = Math.max(own, sum);
    span.set(id, v);
    return v;
  };
  // Tiefe → maximale Ausdehnung je Ebene für gleichmäßige Zeilen
  const depthMax: number[] = [];
  const depthOf = (id: string, d: number) => { depthMax[d] = Math.max(depthMax[d] ?? 0, mainSz(id)); children.get(id)!.forEach((k) => depthOf(k, d + 1)); };
  const res: Positions = new Map();
  const place = (id: string, start: number, d: number) => {
    const s = span.get(id)!;
    const mainPos = depthMax.slice(0, d).reduce((a, b) => a + b + gapY, horizontal ? origin.x : origin.y);
    const c = start + (s - cross(id)) / 2;
    res.set(id, horizontal ? { x: mainPos, y: c } : { x: c, y: mainPos });
    const kids = children.get(id)!;
    const kidsSpan = kids.reduce((a, k) => a + span.get(k)!, 0) + Math.max(0, kids.length - 1) * gapX;
    let p = start + (s - kidsSpan) / 2;
    for (const k of kids) { place(k, p, d + 1); p += span.get(k)! + gapX; }
  };
  let start = horizontal ? origin.y : origin.x;
  for (const r of roots) { measure(r); depthOf(r, 0); }
  for (const r of roots) { place(r, start, 0); start += span.get(r)! + gapX * 2; }
  return res;
}

function mindmapLayout(nodes: readonly LayoutNode[], edges: readonly LayoutEdge[], gapX: number, gapY: number, origin: { x: number; y: number }): Positions {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { roots, children } = spanningTree(nodes, edges);
  const root = roots[0];
  const res: Positions = new Map();
  const rootNode = byId.get(root)!;
  res.set(root, { x: origin.x, y: origin.y });
  const kids = children.get(root)!;
  const right = kids.filter((_, i) => i % 2 === 0);
  const left = kids.filter((_, i) => i % 2 === 1);
  const side = (list: string[], dir: 1 | -1) => {
    const subNodes: LayoutNode[] = [];
    const subEdges: LayoutEdge[] = [];
    const collect = (id: string) => { subNodes.push(byId.get(id)!); for (const k of children.get(id)!) { subEdges.push({ from: id, to: k }); collect(k); } };
    list.forEach(collect);
    if (!subNodes.length) return;
    const pos = treeLayout(subNodes, subEdges, gapY * 0.6, gapX * 1.4, { x: 0, y: 0 }, true);
    let minY = Infinity, maxY = -Infinity;
    for (const [id, p] of pos) { minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y + byId.get(id)!.height); }
    const offY = origin.y + rootNode.height / 2 - (minY + maxY) / 2;
    for (const [id, p] of pos) {
      const n = byId.get(id)!;
      const x = dir === 1 ? origin.x + rootNode.width + gapX * 1.4 + p.x : origin.x - gapX * 1.4 - p.x - n.width;
      res.set(id, { x, y: p.y + offY });
    }
  };
  side(right, 1);
  side(left, -1);
  // weitere Wurzeln (nicht verbundene Knoten) unterhalb ablegen
  let y = origin.y + Math.max(...[...res.entries()].map(([id, p]) => p.y + byId.get(id)!.height)) + gapY * 1.5;
  for (const r of roots.slice(1)) {
    const sub: LayoutNode[] = [];
    const subE: LayoutEdge[] = [];
    const c = (id: string) => { sub.push(byId.get(id)!); for (const k of children.get(id)!) { subE.push({ from: id, to: k }); c(k); } };
    c(r);
    const pos = treeLayout(sub, subE, gapX, gapY, { x: origin.x, y }, false);
    let h = 0;
    for (const [id, p] of pos) { res.set(id, p); h = Math.max(h, p.y + byId.get(id)!.height - y); }
    y += h + gapY * 1.5;
  }
  return res;
}

/** Gesamtrahmen einer Anordnung. */
export function boundsOf(nodes: readonly LayoutNode[], pos: Positions) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const n of nodes) { const p = pos.get(n.id); if (!p) continue; x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x + n.width); y2 = Math.max(y2, p.y + n.height); }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

/** Einfache Überlappungsprüfung (für Tests und als Qualitätskontrolle). */
export function overlaps(nodes: readonly LayoutNode[], pos: Positions): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
    const a = nodes[i], b = nodes[j], pa = pos.get(a.id)!, pb = pos.get(b.id)!;
    if (pa.x < pb.x + b.width && pb.x < pa.x + a.width && pa.y < pb.y + b.height && pb.y < pa.y + a.height) out.push([a.id, b.id]);
  }
  return out;
}
