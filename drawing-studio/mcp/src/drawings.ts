// Reine Auswertung von Zeichnungen für Claude: Struktur, Analyse, SVG, Erstellen aus nexus-diagram.
// Nutzt dieselben Kernmodule wie die App (../../src/core), damit Formate garantiert übereinstimmen.
import { toDiagram, summarize, validateDiagram, normalizeDiagram, toSkeleton, type NexusDiagram, type RawElement, type Skeleton } from "../../src/core/structured.ts";
import { renderSvg } from "../../src/core/svg.ts";
import { sanitizeContent, emptyContent, type DrawingContent } from "../../src/core/doc.ts";

export interface DrawingInfo { id: string; title: string; project?: string | null; updated_at?: string; element_count?: number; rev?: number; role?: string; }

/** Noch nicht im Editor geöffnete Zeichnungen (von Claude/Vorlage angelegt) haben nur ein Skelett. */
export function skeletonToRaw(skel: Skeleton[]): RawElement[] {
  const out: RawElement[] = [];
  for (const s of skel) {
    const id = String(s.id ?? `sk-${out.length}`);
    const base = { id, type: s.type, x: Number(s.x ?? 0), y: Number(s.y ?? 0), width: Number(s.width ?? 0), height: Number(s.height ?? 0), version: 1, versionNonce: 1, isDeleted: false, groupIds: (s.groupIds as string[]) ?? [], customData: s.customData as Record<string, unknown> | undefined } as RawElement;
    const label = (s.label as { text?: string } | undefined)?.text;
    if (s.type === "arrow" || s.type === "line") {
      const start = (s.start as { id?: string } | undefined)?.id, end = (s.end as { id?: string } | undefined)?.id;
      out.push({ ...base, points: (s.points as [number, number][]) ?? [[0, 0], [base.width, base.height]], startBinding: start ? { elementId: start } : null, endBinding: end ? { elementId: end } : null,
        startArrowhead: (s.startArrowhead as string | null) ?? null, endArrowhead: s.type === "arrow" ? ((s.endArrowhead as string | null | undefined) === undefined ? "arrow" : (s.endArrowhead as string | null)) : null, strokeStyle: s.strokeStyle } as RawElement);
    } else if (s.type === "text") {
      out.push({ ...base, text: String(s.text ?? ""), fontSize: s.fontSize ?? 20 } as RawElement);
      continue;
    } else if (s.type === "frame") {
      out.push({ ...base, name: s.name ?? null } as RawElement);
      continue;
    } else out.push({ ...base, backgroundColor: s.backgroundColor, strokeColor: s.strokeColor, roundness: s.roundness ?? null } as RawElement);
    if (label) {
      const tid = `${id}-label`;
      (out[out.length - 1] as RawElement & { boundElements: unknown[] }).boundElements = [{ id: tid, type: "text" }];
      out.push({ id: tid, type: "text", x: base.x, y: base.y, width: base.width, height: 24, text: label, containerId: id, version: 1, versionNonce: 1, isDeleted: false, groupIds: [] } as unknown as RawElement);
    }
  }
  return out;
}

export function elementsOf(content: DrawingContent): RawElement[] {
  const els = content.elements.filter((e) => !e.isDeleted);
  if (!els.length && content.skeleton?.length) return skeletonToRaw(content.skeleton as Skeleton[]);
  return content.elements;
}

export function structured(content: unknown, meta: { id?: string; title?: string; project?: string | null; updated_at?: string } = {}): NexusDiagram {
  const c = sanitizeContent(content);
  return toDiagram(elementsOf(c), { id: meta.id, title: meta.title, project: meta.project ?? null, updatedAt: meta.updated_at, layers: c.meta.layers, background: c.appState.viewBackgroundColor });
}

/** Auffälligkeiten, die für Review/Weiterarbeit nützlich sind. */
export function analyze(d: NexusDiagram) {
  const { counts, outline } = summarize(d);
  const shapes = d.elements.filter((e) => !["text", "frame", "line", "arrow", "freehand"].includes(e.type));
  const connected = new Set<string>();
  for (const c of d.connections ?? []) { if (c.from) connected.add(c.from); if (c.to) connected.add(c.to); }
  const isolated = shapes.filter((s) => !connected.has(s.id)).map((s) => s.label || s.id);
  const unlabeled = shapes.filter((s) => !s.label && s.type !== "image").map((s) => s.id);
  const dangling = (d.connections ?? []).filter((c) => !c.from || !c.to).map((c) => c.label || c.id);
  const boxes = shapes.filter((s) => s.width && s.height).map((s) => ({ id: s.label || s.id, x: s.x!, y: s.y!, width: s.width!, height: s.height! }));
  const overlapping: string[] = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j])) overlapping.push(`${boxes[i].id} ↔ ${boxes[j].id}`);
  // Zyklen (z. B. Schleifen im Ablauf)
  const adj = new Map<string, string[]>();
  for (const c of d.connections ?? []) if (c.from && c.to) adj.set(c.from, [...(adj.get(c.from) ?? []), c.to]);
  const state = new Map<string, number>(); let cycles = 0;
  const visit = (n: string) => { state.set(n, 1); for (const m of adj.get(n) ?? []) { if (state.get(m) === 1) cycles++; else if (!state.get(m)) visit(m); } state.set(n, 2); };
  for (const n of adj.keys()) if (!state.get(n)) visit(n);
  const label = new Map(d.elements.map((e) => [e.id, e.label || e.id]));
  const indeg = new Map<string, number>();
  for (const c of d.connections ?? []) if (c.to) indeg.set(c.to, (indeg.get(c.to) ?? 0) + 1);
  const roots = [...adj.keys()].filter((k) => !indeg.get(k)).map((k) => label.get(k));
  const b = boxes.length ? { x: Math.min(...boxes.map((q) => q.x)), y: Math.min(...boxes.map((q) => q.y)), width: Math.max(...boxes.map((q) => q.x + q.width)) - Math.min(...boxes.map((q) => q.x)), height: Math.max(...boxes.map((q) => q.y + q.height)) - Math.min(...boxes.map((q) => q.y)) } : null;
  return {
    counts, shapes: shapes.length, connections: (d.connections ?? []).length, pages: (d.pages ?? []).length, layers: (d.layers ?? []).map((l) => l.name),
    roots, cycles, isolated, unlabeled: unlabeled.length, danglingConnections: dangling, overlapping: overlapping.slice(0, 50),
    bounds: b ? { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) } : null,
    outline,
  };
}

type Box = { x: number; y: number; width: number; height: number };
/** Echte Überlappung (mehr als 2 px), Berühren zählt nicht */
const hit = (a: Box, b: Box) => a.x + 2 < b.x + b.width && b.x + 2 < a.x + a.width && a.y + 2 < b.y + b.height && b.y + 2 < a.y + a.height;

export function svgOf(content: unknown): string {
  const c = sanitizeContent(content);
  return renderSvg(elementsOf(c), { background: c.appState.viewBackgroundColor ?? "#ffffff", files: c.files });
}

/** Neue Zeichnung aus nexus-diagram: wird beim ersten Öffnen im Editor in echte Formen umgewandelt. */
export function contentFromDiagram(input: unknown): { content: DrawingContent; diagram: NexusDiagram; elementCount: number } {
  const v = validateDiagram(input);
  if (!v.ok) throw new Error(`Diagramm ungültig:\n${v.errors.slice(0, 12).join("\n")}`);
  const diagram = normalizeDiagram(v.diagram);
  const content: DrawingContent = { ...emptyContent(), skeleton: toSkeleton(diagram) };
  if (diagram.layers?.length) content.meta = { layers: diagram.layers.map((l) => ({ id: l.id, name: l.name, visible: l.visible !== false, locked: !!l.locked })), activeLayer: diagram.layers[0].id };
  return { content, diagram, elementCount: diagram.elements.length + (diagram.connections?.length ?? 0) };
}
