// „nexus-diagram“ – strukturiertes, für Menschen und KI lesbares Austauschformat.
// Es beschreibt eine Zeichnung als Elemente, Verbindungen, Gruppen, Ebenen und Seiten,
// ohne Excalidraw-Interna (Versionen, Zufallszahlen, Freihand-Punktwolken).
// Pure Funktionen ohne DOM: werden in der App, in Tests und im MCP-Server verwendet.
// Spezifikation: DRAWING_STUDIO_CLAUDE_INTEGRATION.md

import { layoutGraph, type LayoutMode } from "./layout.ts";

export const FORMAT = "nexus-diagram";
export const FORMAT_VERSION = 1;

export type ShapeKind =
  | "rectangle" | "rounded-rectangle" | "ellipse" | "circle" | "diamond" | "triangle"
  | "sticky-note" | "text" | "image" | "freehand" | "line" | "polygon" | "arrow" | "frame" | "embed";

export type Routing = "straight" | "curved" | "orthogonal";
export type Arrowhead = "arrow" | "bar" | "dot" | "circle" | "triangle" | "diamond" | null;

export interface DiagramStyle {
  stroke?: string;
  fill?: string;
  /** Textfarbe der Beschriftung (Standard: Linienfarbe) */
  color?: string;
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  opacity?: number;
  fontSize?: number;
  fontFamily?: string;
  textAlign?: "left" | "center" | "right";
  roughness?: number;
}

export interface DiagramElement {
  id: string;
  type: ShapeKind;
  label?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
  style?: DiagramStyle;
  layer?: string;
  groups?: string[];
  page?: string;
  locked?: boolean;
  hidden?: boolean;
  link?: string;
  /** nur bei Freihand/Linien: Anzahl der Punkte (die Punkte selbst sind nur im nativen Format) */
  points?: number;
  /** nur bei Bildern */
  image?: { fileId: string; mimeType?: string };
  /** nur bei Linien: Punkte relativ zu x/y (ohne Angabe: Platzhalter-Rahmen) */
  path?: [number, number][];
  /** freie Zusatzdaten, landen in customData (z. B. Mindmap-Zuordnung) */
  meta?: Record<string, unknown>;
}

export interface DiagramConnection {
  id: string;
  from: string | null;
  to: string | null;
  label?: string;
  routing?: Routing;
  startArrow?: Arrowhead;
  endArrow?: Arrowhead;
  style?: DiagramStyle;
  layer?: string;
  /** absolute Start-/Endpunkte (zur Orientierung, falls nicht verbunden) */
  start?: { x: number; y: number };
  end?: { x: number; y: number };
  /** freie Zusatzdaten, landen in customData */
  meta?: Record<string, unknown>;
}

export interface DiagramLayer { id: string; name: string; visible: boolean; locked: boolean; }
export interface DiagramPage { id: string; name: string; x: number; y: number; width: number; height: number; elements: string[]; }
export interface DiagramGroup { id: string; elements: string[]; }

export interface NexusDiagram {
  format: typeof FORMAT;
  version: typeof FORMAT_VERSION;
  document: {
    id?: string;
    title: string;
    project?: string | null;
    createdAt?: string;
    updatedAt?: string;
    generator?: string;
    canvas?: { background?: string; theme?: "light" | "dark"; grid?: boolean };
  };
  pages: DiagramPage[];
  layers: DiagramLayer[];
  groups: DiagramGroup[];
  elements: DiagramElement[];
  connections: DiagramConnection[];
  /** Nur Lesehilfe: Zählwerte und Gliederung als Text. Beim Import ignoriert. */
  summary?: { counts: Record<string, number>; outline: string };
  /** Optional beim Import: automatische Anordnung, falls Elemente keine Position haben */
  layout?: LayoutMode;
}

// ---------------------------------------------------------------- Excalidraw → nexus-diagram

/** Lose Typisierung eines gespeicherten Excalidraw-Elements (JSON). */
export type RawElement = {
  id: string; type: string; x: number; y: number; width: number; height: number; angle?: number;
  isDeleted?: boolean; strokeColor?: string; backgroundColor?: string; strokeWidth?: number; strokeStyle?: string;
  opacity?: number; roughness?: number; roundness?: { type: number } | null; groupIds?: string[]; frameId?: string | null;
  locked?: boolean; link?: string | null; customData?: Record<string, unknown> | null; containerId?: string | null;
  text?: string; originalText?: string; fontSize?: number; fontFamily?: number; textAlign?: string;
  boundElements?: { id: string; type: string }[] | null; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null;
  points?: [number, number][]; elbowed?: boolean; startArrowhead?: string | null; endArrowhead?: string | null;
  fileId?: string | null; name?: string | null; version?: number; versionNonce?: number; index?: string | null;
  [k: string]: unknown;
};

export const FONT_NAMES: Record<number, string> = { 1: "Virgil", 2: "Helvetica", 3: "Cascadia", 5: "Excalifont", 6: "Nunito", 7: "Lilita One", 8: "Comic Shanns", 9: "Liberation Sans" };
export const FONT_IDS: Record<string, number> = Object.fromEntries(Object.entries(FONT_NAMES).map(([k, v]) => [v.toLowerCase(), Number(k)]));

const round = (n: number | undefined) => (typeof n === "number" ? Math.round(n * 10) / 10 : undefined);

function kindOf(e: RawElement): ShapeKind {
  const k = e.customData?.nexusKind;
  if (typeof k === "string" && ["sticky-note", "triangle"].includes(k)) return k as ShapeKind;
  switch (e.type) {
    case "rectangle": return e.roundness ? "rounded-rectangle" : "rectangle";
    case "ellipse": return Math.abs(e.width - e.height) < 2 ? "circle" : "ellipse";
    case "diamond": return "diamond";
    case "text": return "text";
    case "image": return "image";
    case "freedraw": return "freehand";
    case "frame": case "magicframe": return "frame";
    case "embeddable": case "iframe": return "embed";
    case "arrow": return "arrow";
    case "line": {
      const p = e.points ?? [];
      const closed = p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1;
      return closed ? (p.length === 4 ? "triangle" : "polygon") : "line";
    }
    default: return "rectangle";
  }
}

function styleOf(e: RawElement): DiagramStyle {
  const s: DiagramStyle = {};
  if (e.strokeColor) s.stroke = e.strokeColor;
  if (e.backgroundColor && e.backgroundColor !== "transparent") s.fill = e.backgroundColor;
  if (e.strokeWidth) s.strokeWidth = e.strokeWidth;
  if (e.strokeStyle && e.strokeStyle !== "solid") s.strokeStyle = e.strokeStyle as DiagramStyle["strokeStyle"];
  if (typeof e.opacity === "number" && e.opacity !== 100) s.opacity = e.opacity;
  if (e.type === "text") {
    if (e.fontSize) s.fontSize = e.fontSize;
    if (e.fontFamily) s.fontFamily = FONT_NAMES[e.fontFamily] ?? String(e.fontFamily);
    if (e.textAlign && e.textAlign !== "left") s.textAlign = e.textAlign as DiagramStyle["textAlign"];
  }
  return s;
}

const routingOf = (e: RawElement): Routing => (e.elbowed ? "orthogonal" : e.roundness ? "curved" : "straight");

export interface ToDiagramMeta {
  id?: string; title?: string; project?: string | null; createdAt?: string; updatedAt?: string;
  layers?: DiagramLayer[]; background?: string; theme?: "light" | "dark"; grid?: boolean;
}

export function toDiagram(rawElements: readonly RawElement[], meta: ToDiagramMeta = {}): NexusDiagram {
  const all = rawElements.filter((e) => !e.isDeleted && e.type !== "selection");
  const byId = new Map(all.map((e) => [e.id, e]));
  const labelOf = new Map<string, string>();
  for (const e of all) if (e.type === "text" && e.containerId && byId.has(e.containerId)) labelOf.set(e.containerId, (e.originalText ?? e.text ?? "").trim());
  const elements: DiagramElement[] = [];
  const connections: DiagramConnection[] = [];
  const groupMap = new Map<string, string[]>();
  const pages: DiagramPage[] = [];
  for (const e of all) {
    if (e.type === "text" && e.containerId && byId.has(e.containerId)) continue; // ist Beschriftung
    for (const g of e.groupIds ?? []) (groupMap.get(g) ?? groupMap.set(g, []).get(g)!).push(e.id);
    const layer = typeof e.customData?.layer === "string" ? (e.customData.layer as string) : undefined;
    const hidden = e.customData?.hidden === true;
    if (e.type === "arrow") {
      const pts = e.points ?? [[0, 0], [e.width, e.height]];
      const last = pts[pts.length - 1];
      const c: DiagramConnection = {
        id: e.id,
        from: e.startBinding?.elementId ?? null,
        to: e.endBinding?.elementId ?? null,
        routing: routingOf(e),
        startArrow: (e.startArrowhead ?? null) as Arrowhead,
        endArrow: (e.endArrowhead ?? null) as Arrowhead,
        start: { x: round(e.x + pts[0][0])!, y: round(e.y + pts[0][1])! },
        end: { x: round(e.x + last[0])!, y: round(e.y + last[1])! },
      };
      const lbl = labelOf.get(e.id);
      if (lbl) c.label = lbl;
      const st = styleOf(e);
      if (Object.keys(st).length) c.style = st;
      if (layer) c.layer = layer;
      connections.push(c);
      continue;
    }
    if (e.type === "frame" || e.type === "magicframe") {
      pages.push({ id: e.id, name: e.name || `Seite ${pages.length + 1}`, x: round(e.x)!, y: round(e.y)!, width: round(e.width)!, height: round(e.height)!, elements: [] });
      continue;
    }
    const d: DiagramElement = { id: e.id, type: kindOf(e), x: round(e.x), y: round(e.y), width: round(e.width), height: round(e.height) };
    if (e.angle) d.angle = round(e.angle);
    const lbl = e.type === "text" ? (e.originalText ?? e.text ?? "").trim() : labelOf.get(e.id);
    if (lbl) d.label = lbl;
    const st = styleOf(e);
    if (Object.keys(st).length) d.style = st;
    if (layer) d.layer = layer;
    if (e.groupIds?.length) d.groups = [...e.groupIds];
    if (e.frameId) d.page = e.frameId;
    if (e.locked) d.locked = true;
    if (hidden) d.hidden = true;
    if (e.link) d.link = e.link;
    if ((e.type === "freedraw" || e.type === "line") && e.points) d.points = e.points.length;
    if (e.type === "image" && e.fileId) d.image = { fileId: e.fileId };
    elements.push(d);
  }
  for (const p of pages) p.elements = elements.filter((el) => el.page === p.id).map((el) => el.id);
  const diagram: NexusDiagram = {
    format: FORMAT,
    version: FORMAT_VERSION,
    document: {
      id: meta.id, title: meta.title ?? "Unbenannt", project: meta.project ?? null,
      createdAt: meta.createdAt, updatedAt: meta.updatedAt, generator: "Nexus Drawing Studio",
      canvas: { background: meta.background, theme: meta.theme, grid: meta.grid },
    },
    pages,
    layers: meta.layers ?? [],
    groups: [...groupMap.entries()].map(([id, els]) => ({ id, elements: els })),
    elements,
    connections,
  };
  diagram.summary = summarize(diagram);
  return diagram;
}

export function summarize(d: NexusDiagram): { counts: Record<string, number>; outline: string } {
  const counts: Record<string, number> = {};
  for (const e of d.elements) counts[e.type] = (counts[e.type] ?? 0) + 1;
  counts.connections = d.connections.length;
  return { counts, outline: outline(d) };
}

/** Gliederung als eingerückter Text, z. B. „START → LOGIN → DASHBOARD“. */
export function outline(d: NexusDiagram): string {
  const name = new Map(d.elements.map((e) => [e.id, e.label || `${e.type} ${e.id.slice(0, 4)}`]));
  const out = new Map<string, { to: string; label?: string }[]>();
  const indeg = new Map<string, number>();
  for (const c of d.connections) {
    if (!c.from || !c.to || !name.has(c.from) || !name.has(c.to)) continue;
    (out.get(c.from) ?? out.set(c.from, []).get(c.from)!).push({ to: c.to, label: c.label });
    indeg.set(c.to, (indeg.get(c.to) ?? 0) + 1);
  }
  const nodes = d.elements.filter((e) => out.has(e.id) || indeg.has(e.id));
  if (!nodes.length) {
    return d.elements.filter((e) => e.label).map((e) => `- ${e.label}`).join("\n");
  }
  const lines: string[] = [];
  const visited = new Set<string>();
  const roots = nodes.filter((n) => !indeg.has(n.id));
  const walk = (id: string, depth: number, via?: string) => {
    const pad = "  ".repeat(depth);
    const lbl = via ? ` (${via})` : "";
    if (visited.has(id)) { lines.push(`${pad}→ ${name.get(id)}${lbl} ↺`); return; }
    visited.add(id);
    lines.push(`${pad}${depth ? "→ " : ""}${name.get(id)}${lbl}`);
    for (const c of out.get(id) ?? []) walk(c.to, depth + 1, c.label);
  };
  for (const r of roots.length ? roots : [nodes[0]]) walk(r.id, 0);
  for (const n of nodes) if (!visited.has(n.id)) walk(n.id, 0);
  const loose = d.elements.filter((e) => e.label && !out.has(e.id) && !indeg.has(e.id));
  if (loose.length) lines.push("", "Ohne Verbindung:", ...loose.map((e) => `- ${e.label}`));
  return lines.join("\n");
}

// ---------------------------------------------------------------- nexus-diagram → Excalidraw-Skelett

/** Ausgangswerte für neue Formen (Excalidraw-Skelett-Format). */
export const DEFAULTS = { width: 180, height: 72, stroke: "#1e1e1e", font: 6, fontSize: 18 };
export const STICKY_FILL = "#ffec99";

export type Skeleton = Record<string, unknown> & { type: string };

const toFill = (s?: DiagramStyle) => (s?.fill ? { backgroundColor: s.fill, fillStyle: "solid" } : {});
const baseStyle = (s?: DiagramStyle) => ({
  strokeColor: s?.stroke ?? DEFAULTS.stroke,
  strokeWidth: s?.strokeWidth ?? 2,
  strokeStyle: s?.strokeStyle ?? "solid",
  roughness: s?.roughness ?? 0,
  opacity: s?.opacity ?? 100,
  ...toFill(s),
});
const labelOpts = (text: string, s?: DiagramStyle) => ({
  text,
  fontSize: s?.fontSize ?? DEFAULTS.fontSize,
  fontFamily: (s?.fontFamily && FONT_IDS[s.fontFamily.toLowerCase()]) || DEFAULTS.font,
  ...(s?.textAlign ? { textAlign: s.textAlign } : {}),
  ...(s?.color ? { strokeColor: s.color } : {}),
});

/** Fehlende Größen ergänzen und – falls Positionen fehlen – automatisch anordnen. */
export function normalizeDiagram(input: Partial<NexusDiagram> & { elements: DiagramElement[] }): NexusDiagram {
  const els = input.elements.map((e) => {
    const est = estimateSize(e);
    return { ...e, width: e.width ?? est.width, height: e.height ?? est.height };
  });
  const connections = (input.connections ?? []).map((c, i) => ({ ...c, id: c.id || `c${i}` }));
  const needLayout = els.some((e) => typeof e.x !== "number" || typeof e.y !== "number");
  if (needLayout) {
    const pos = layoutGraph(
      els.map((e) => ({ id: e.id, width: e.width!, height: e.height! })),
      connections.filter((c) => c.from && c.to).map((c) => ({ from: c.from!, to: c.to! })),
      { mode: input.layout ?? "down" },
    );
    for (const e of els) if (typeof e.x !== "number" || typeof e.y !== "number") { const p = pos.get(e.id)!; e.x = p.x; e.y = p.y; }
  }
  return {
    format: FORMAT, version: FORMAT_VERSION,
    document: input.document ?? { title: "Unbenannt" },
    pages: input.pages ?? [], layers: input.layers ?? [], groups: input.groups ?? [],
    elements: els, connections,
  };
}

function estimateSize(e: DiagramElement): { width: number; height: number } {
  const lines = (e.label ?? "").split("\n");
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const fs = e.style?.fontSize ?? DEFAULTS.fontSize;
  const textW = longest * fs * 0.58;
  switch (e.type) {
    case "text": return { width: Math.max(20, textW), height: lines.length * fs * 1.25 };
    case "circle": { const s = Math.max(90, textW + 50); return { width: s, height: s }; }
    case "diamond": return { width: Math.max(150, textW * 1.6 + 40), height: Math.max(100, lines.length * fs * 1.25 + 60) };
    case "triangle": return { width: Math.max(140, textW * 1.6 + 30), height: Math.max(110, lines.length * fs * 1.25 + 70) };
    case "sticky-note": return { width: Math.max(200, textW + 40), height: Math.max(160, lines.length * fs * 1.3 + 40) };
    case "ellipse": return { width: Math.max(DEFAULTS.width, textW * 1.3 + 40), height: Math.max(DEFAULTS.height, lines.length * fs * 1.25 + 40) };
    default: return { width: Math.max(DEFAULTS.width, textW + 40), height: Math.max(DEFAULTS.height, lines.length * fs * 1.25 + 32) };
  }
}

function anchor(e: DiagramElement, toward?: DiagramElement): { x: number; y: number } {
  const cx = e.x! + e.width! / 2, cy = e.y! + e.height! / 2;
  if (!toward) return { x: cx, y: e.y! + e.height! };
  const tx = toward.x! + toward.width! / 2, ty = toward.y! + toward.height! / 2;
  const dx = tx - cx, dy = ty - cy;
  if (Math.abs(dy) * e.width! >= Math.abs(dx) * e.height!) return { x: cx, y: dy > 0 ? e.y! + e.height! : e.y! };
  return { x: dx > 0 ? e.x! + e.width! : e.x!, y: cy };
}

/**
 * Wandelt ein nexus-diagram in Excalidraw-Skelette um, die die App mit
 * `convertToExcalidrawElements` in echte, bearbeitbare Elemente verwandelt
 * (inkl. gebundener Beschriftungen und Pfeil-Bindungen).
 */
export function toSkeleton(input: Partial<NexusDiagram> & { elements: DiagramElement[] }): Skeleton[] {
  const d = normalizeDiagram(input);
  const byId = new Map(d.elements.map((e) => [e.id, e]));
  const out: Skeleton[] = [];
  const custom = (e: DiagramElement, extra: Record<string, unknown> = {}) => {
    const c: Record<string, unknown> = { ...(e.meta ?? {}), ...extra };
    if (e.layer) c.layer = e.layer;
    if (e.hidden) c.hidden = true;
    return Object.keys(c).length ? { customData: c } : {};
  };
  const common = (e: DiagramElement) => ({
    id: e.id, x: e.x!, y: e.y!, width: e.width!, height: e.height!,
    ...(e.angle ? { angle: e.angle } : {}), ...(e.locked ? { locked: true } : {}),
    ...(e.groups?.length ? { groupIds: e.groups } : {}), ...(e.link ? { link: e.link } : {}),
  });
  for (const e of d.elements) {
    const label = e.label ? { label: labelOpts(e.label, e.style) } : {};
    switch (e.type) {
      case "rectangle": case "rounded-rectangle":
        out.push({ type: "rectangle", ...common(e), ...baseStyle(e.style), roundness: e.type === "rounded-rectangle" ? { type: 3 } : null, ...label, ...custom(e) });
        break;
      case "sticky-note":
        out.push({ type: "rectangle", ...common(e), ...baseStyle({ stroke: "#c4a000", fill: STICKY_FILL, strokeWidth: 1, ...e.style }), roundness: { type: 3 },
          ...(e.label ? { label: { ...labelOpts(e.label, e.style), textAlign: "left", verticalAlign: "top" } } : {}), ...custom(e, { nexusKind: "sticky-note" }) });
        break;
      case "ellipse": case "circle":
        out.push({ type: "ellipse", ...common(e), ...baseStyle(e.style), ...label, ...custom(e) });
        break;
      case "diamond":
        out.push({ type: "diamond", ...common(e), ...baseStyle(e.style), ...label, ...custom(e) });
        break;
      case "triangle": {
        const w = e.width!, h = e.height!;
        const g = e.label ? { groupIds: [...(e.groups ?? []), `${e.id}-g`] } : {};
        out.push({ type: "line", ...common(e), ...g, ...baseStyle(e.style), points: [[w / 2, 0], [w, h], [0, h], [w / 2, 0]], ...custom(e, { nexusKind: "triangle" }) });
        if (e.label) out.push({ type: "text", id: `${e.id}-label`, x: e.x! + w * 0.2, y: e.y! + h * 0.55, width: w * 0.6, text: e.label, fontSize: e.style?.fontSize ?? 16, fontFamily: DEFAULTS.font, textAlign: "center", groupIds: [...(e.groups ?? []), `${e.id}-g`] });
        break;
      }
      case "text":
        // Breite/Höhe misst Excalidraw selbst – geschätzte Maße würden Text abschneiden
        out.push({ type: "text", ...common(e), width: undefined, height: undefined, text: e.label ?? "", fontSize: e.style?.fontSize ?? DEFAULTS.fontSize, fontFamily: (e.style?.fontFamily && FONT_IDS[e.style.fontFamily.toLowerCase()]) || DEFAULTS.font, strokeColor: e.style?.color ?? e.style?.stroke ?? DEFAULTS.stroke, ...(e.style?.textAlign ? { textAlign: e.style.textAlign } : {}), ...custom(e) });
        break;
      case "frame":
        out.push({ type: "frame", ...common(e), name: e.label ?? "Seite", children: d.elements.filter((x) => x.page === e.id).map((x) => x.id) });
        break;
      case "line": case "polygon": case "freehand": case "image": case "embed": case "arrow":
        if (e.type === "line" && e.path && e.path.length >= 2) {
          const xs = e.path.map((q) => q[0]), ys = e.path.map((q) => q[1]);
          out.push({ type: "line", ...common(e), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), ...baseStyle(e.style), roundness: null, points: e.path.map(([px, py]) => [px, py]), ...custom(e) });
          break;
        }
        // ohne Punktdaten nicht rekonstruierbar → als beschrifteter Platzhalter-Rahmen
        out.push({ type: "rectangle", ...common(e), ...baseStyle({ strokeStyle: "dashed", ...e.style }), ...(e.label ? label : { label: labelOpts(e.type === "image" ? "Bild" : e.type, e.style) }), ...custom(e) });
        break;
    }
  }
  for (const p of d.pages) {
    if (byId.has(p.id)) continue;
    out.push({ type: "frame", id: p.id, x: p.x, y: p.y, width: p.width, height: p.height, name: p.name, children: p.elements });
  }
  for (const c of d.connections) {
    const a = c.from ? byId.get(c.from) : undefined;
    const b = c.to ? byId.get(c.to) : undefined;
    const s = a ? anchor(a, b) : c.start ?? { x: 0, y: 0 };
    const t = b ? anchor(b, a) : c.end ?? { x: s.x + 120, y: s.y };
    const sk: Skeleton = {
      type: "arrow", id: c.id, x: s.x, y: s.y, width: t.x - s.x, height: t.y - s.y,
      points: [[0, 0], [t.x - s.x, t.y - s.y]],
      ...baseStyle(c.style),
      startArrowhead: c.startArrow ?? null,
      endArrowhead: c.endArrow === undefined ? "arrow" : c.endArrow,
      ...(c.routing === "orthogonal" ? { elbowed: true, roundness: null } : c.routing === "curved" ? { roundness: { type: 2 } } : { roundness: null }),
      // Dreiecke (Linien) und Seiten (Frames) lassen sich in Excalidraw nicht binden – dort nur Endpunkte
      ...(a && a.type !== "triangle" && a.type !== "frame" ? { start: { id: a.id } } : {}),
      ...(b && b.type !== "triangle" && b.type !== "frame" ? { end: { id: b.id } } : {}),
      ...(c.label ? { label: labelOpts(c.label, { fontSize: 14, ...c.style }) } : {}),
      ...(c.layer || c.meta ? { customData: { ...(c.meta ?? {}), ...(c.layer ? { layer: c.layer } : {}) } } : {}),
    };
    out.push(sk);
  }
  return out;
}

/** Prüft ein (z. B. von Claude erzeugtes) Diagramm und liefert verständliche Fehler. */
export function validateDiagram(input: unknown): { ok: true; diagram: Partial<NexusDiagram> & { elements: DiagramElement[] } } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== "object") return { ok: false, errors: ["Kein Objekt."] };
  const d = input as Partial<NexusDiagram>;
  if (!Array.isArray(d.elements)) return { ok: false, errors: ["„elements“ fehlt oder ist keine Liste."] };
  const kinds = new Set<ShapeKind>(["rectangle", "rounded-rectangle", "ellipse", "circle", "diamond", "triangle", "sticky-note", "text", "frame", "line", "polygon", "freehand", "image", "embed", "arrow"]);
  const ids = new Set<string>();
  if (d.elements.length > 5000) errors.push("Mehr als 5000 Elemente.");
  d.elements.forEach((e, i) => {
    if (!e || typeof e !== "object") { errors.push(`elements[${i}] ist kein Objekt.`); return; }
    if (typeof e.id !== "string" || !e.id) errors.push(`elements[${i}].id fehlt.`);
    else if (ids.has(e.id)) errors.push(`elements[${i}].id „${e.id}“ ist doppelt.`);
    else ids.add(e.id);
    if (!kinds.has(e.type)) errors.push(`elements[${i}].type „${String(e.type)}“ ist unbekannt.`);
    for (const k of ["x", "y", "width", "height"] as const) if (e[k] !== undefined && (typeof e[k] !== "number" || !Number.isFinite(e[k]))) errors.push(`elements[${i}].${k} ist keine Zahl.`);
    if (e.label !== undefined && typeof e.label !== "string") errors.push(`elements[${i}].label ist kein Text.`);
  });
  (d.connections ?? []).forEach((c, i) => {
    if (!c || typeof c !== "object") { errors.push(`connections[${i}] ist kein Objekt.`); return; }
    if (c.from && !ids.has(c.from)) errors.push(`connections[${i}].from „${c.from}“ existiert nicht.`);
    if (c.to && !ids.has(c.to)) errors.push(`connections[${i}].to „${c.to}“ existiert nicht.`);
    if (c.routing && !["straight", "curved", "orthogonal"].includes(c.routing)) errors.push(`connections[${i}].routing ist ungültig.`);
  });
  if (d.layout && !["down", "right", "tree", "mindmap"].includes(d.layout)) errors.push("„layout“ muss down, right, tree oder mindmap sein.");
  return errors.length ? { ok: false, errors } : { ok: true, diagram: d as Partial<NexusDiagram> & { elements: DiagramElement[] } };
}
