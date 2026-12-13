// Szenen-Operationen auf der Excalidraw-API: Einfügen, Auto-Layout, Ausrichten, Ebenen.
// Alle Änderungen laufen über newElementWith (erhöht version/versionNonce → korrekt für Undo und Sync)
// und updateScene mit CaptureUpdateAction.IMMEDIATELY (ein Undo-Schritt pro Aktion).
import { CaptureUpdateAction, convertToExcalidrawElements, getCommonBounds, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawArrowElement, ExcalidrawTextElement, NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { layoutGraph, type LayoutMode } from "../core/layout.ts";
import { FONT_NAMES, STICKY_FILL, toSkeleton, type DiagramElement, type NexusDiagram, type Skeleton } from "../core/structured.ts";
import type { DiagramLayer } from "../core/structured.ts";

type El = ExcalidrawElement;
type Api = ExcalidrawImperativeAPI;
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

const live = (api: Api) => api.getSceneElements() as readonly NonDeletedExcalidrawElement[];
const isShape = (e: El) => ["rectangle", "ellipse", "diamond", "image", "frame", "embeddable", "iframe"].includes(e.type) || (e.type === "line" && e.customData?.nexusKind === "triangle") || (e.type === "text" && !(e as ExcalidrawTextElement).containerId);
export const isHidden = (e: El) => e.customData?.hidden === true;

export function commit(api: Api, elements: readonly El[], selectIds?: string[]) {
  api.updateScene({
    elements,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    ...(selectIds ? { appState: { selectedElementIds: Object.fromEntries(selectIds.map((id) => [id, true])) } as never } : {}),
  });
}

export function selected(api: Api): NonDeletedExcalidrawElement[] {
  const ids = api.getAppState().selectedElementIds;
  return live(api).filter((e) => ids[e.id]);
}

/** Mittelpunkt des sichtbaren Bereichs in Szenen-Koordinaten */
export function viewCenter(api: Api) {
  const s = api.getAppState();
  return { x: -s.scrollX + s.width / 2 / s.zoom.value, y: -s.scrollY + s.height / 2 / s.zoom.value };
}

/** Wandelt Skelette in echte Elemente um und fügt sie in der Bildmitte (oder an `at`) ein. */
export function insertSkeleton(api: Api, skeleton: Skeleton[], opts: { at?: { x: number; y: number }; layer?: string; keepPosition?: boolean } = {}): El[] {
  const els = convertToExcalidrawElements(skeleton as never, { regenerateIds: true }) as El[];
  if (!els.length) return [];
  const [x1, y1, x2, y2] = getCommonBounds(els as never);
  const c = opts.at ?? viewCenter(api);
  const dx = opts.keepPosition ? 0 : c.x - (x1 + x2) / 2;
  const dy = opts.keepPosition ? 0 : c.y - (y1 + y2) / 2;
  const moved = els.map((e) => {
    const m = { ...e, x: e.x + dx, y: e.y + dy } as Mutable<El>;
    if (opts.layer && opts.layer !== "default") m.customData = { ...(e.customData ?? {}), layer: opts.layer };
    return m as El;
  });
  commit(api, [...api.getSceneElementsIncludingDeleted(), ...moved], moved.filter((e) => !(e.type === "text" && (e as ExcalidrawTextElement).containerId)).map((e) => e.id));
  void fitTexts(api, moved.map((e) => e.id));
  return moved;
}

/**
 * Eingefügte freie Texte auf ihre echte Breite bringen. Excalidraw misst beim Anlegen mit der
 * gerade geladenen Schrift; ist die noch nicht da, wären die Texte zu schmal und abgeschnitten.
 */
export async function fitTexts(api: Api, ids: string[]) {
  if (typeof document === "undefined" || !document.fonts) return;
  const want = new Set(ids);
  const texts = live(api).filter((e): e is ExcalidrawTextElement => want.has(e.id) && e.type === "text" && !(e as ExcalidrawTextElement).containerId && (e as ExcalidrawTextElement).autoResize !== false);
  if (!texts.length) return;
  const fam = (id: number) => FONT_NAMES[id] ?? "Nunito";
  const sample = texts.map((t) => t.text).join(" ");
  try { await Promise.all([...new Set(texts.map((t) => `${t.fontSize}px "${fam(t.fontFamily)}"`))].map((f) => document.fonts.load(f, sample))); } catch { /* Schrift nicht ladbar → Excalidraw-Maße bleiben */ }
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return;
  const upd = new Map<string, { width: number; height: number }>();
  for (const t of texts) {
    ctx.font = `${t.fontSize}px "${fam(t.fontFamily)}"`;
    const lines = t.text.split("\n");
    const width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)));
    const height = Math.ceil(lines.length * t.fontSize * t.lineHeight);
    if (width > t.width + 0.5 || Math.abs(height - t.height) > 0.5) upd.set(t.id, { width: Math.max(width, t.width), height });
  }
  if (!upd.size) return;
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map((e) => (upd.has(e.id) && !e.isDeleted ? (newElementWith(e as never, upd.get(e.id)! as never) as El) : e)),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}

export function insertDiagram(api: Api, d: Partial<NexusDiagram> & { elements: DiagramElement[] }, layer?: string) {
  return insertSkeleton(api, toSkeleton(d), { layer });
}

export function insertTriangle(api: Api, style: { stroke: string; fill: string }, layer?: string) {
  return insertSkeleton(api, toSkeleton({ elements: [{ id: "tri", type: "triangle", width: 160, height: 140, x: 0, y: 0, style: { stroke: style.stroke, fill: style.fill === "transparent" ? undefined : style.fill } }] }), { layer });
}

export function insertSticky(api: Api, layer?: string) {
  return insertSkeleton(api, toSkeleton({ elements: [{ id: "sticky", type: "sticky-note", x: 0, y: 0, width: 220, height: 180, label: "Notiz", style: { fill: STICKY_FILL, stroke: "#c4a000", strokeWidth: 1, fontSize: 20 } }] }), { layer });
}

// ---------------------------------------------------------------- Verschieben + Pfeile neu verbinden

/**
 * Verschiebt Formen auf neue Positionen, zieht gebundene Texte mit und verbindet alle
 * betroffenen Pfeile neu (über Excalidraws convertToExcalidrawElements, also mit der
 * echten Bindungs-Geometrie). Pfeile bleiben dadurch an den Formen hängen.
 */
export function moveShapes(api: Api, positions: Map<string, { x: number; y: number }>) {
  const all = api.getSceneElementsIncludingDeleted();
  const byId = new Map(all.map((e) => [e.id, e]));
  const delta = new Map<string, { dx: number; dy: number }>();
  for (const [id, p] of positions) { const e = byId.get(id); if (e) delta.set(id, { dx: p.x - e.x, dy: p.y - e.y }); }
  let next = all.map((e) => {
    const d = delta.get(e.id);
    if (d && (d.dx || d.dy)) return newElementWith(e as never, { x: e.x + d.dx, y: e.y + d.dy } as never) as El;
    if (e.type === "text" && (e as ExcalidrawTextElement).containerId) {
      const cd = delta.get((e as ExcalidrawTextElement).containerId!);
      if (cd && (cd.dx || cd.dy)) return newElementWith(e as never, { x: e.x + cd.dx, y: e.y + cd.dy } as never) as El;
    }
    return e;
  });
  next = rerouteArrows(next, new Set(delta.keys()));
  commit(api, next);
}

export function rerouteArrows(all: readonly El[], movedIds: Set<string>): El[] {
  const byId = new Map(all.map((e) => [e.id, e]));
  const arrows = all.filter((e): e is ExcalidrawArrowElement => e.type === "arrow" && !e.isDeleted &&
    ((!!e.startBinding && movedIds.has(e.startBinding.elementId)) || (!!e.endBinding && movedIds.has(e.endBinding.elementId))));
  if (!arrows.length) return [...all];
  const involved = new Set<string>();
  for (const a of arrows) { if (a.startBinding) involved.add(a.startBinding.elementId); if (a.endBinding) involved.add(a.endBinding.elementId); }
  const shapes = [...involved].map((id) => byId.get(id)).filter((e): e is El => !!e && !e.isDeleted);
  const labelOf = (a: El) => {
    const t = a.boundElements?.find((b) => b.type === "text");
    return t ? (byId.get(t.id) as ExcalidrawTextElement | undefined) : undefined;
  };
  const skeleton = arrows.map((a) => {
    const lbl = labelOf(a);
    const s = a.startBinding ? byId.get(a.startBinding.elementId) : undefined;
    const t = a.endBinding ? byId.get(a.endBinding.elementId) : undefined;
    return {
      type: "arrow", id: a.id, x: s ? s.x + s.width / 2 : a.x, y: s ? s.y + s.height / 2 : a.y,
      strokeColor: a.strokeColor, backgroundColor: a.backgroundColor, strokeWidth: a.strokeWidth, strokeStyle: a.strokeStyle,
      roughness: a.roughness, opacity: a.opacity, roundness: a.roundness, elbowed: a.elbowed, startArrowhead: a.startArrowhead, endArrowhead: a.endArrowhead,
      groupIds: a.groupIds, frameId: a.frameId, customData: a.customData, locked: a.locked,
      ...(s && !s.isDeleted ? { start: { id: s.id } } : {}),
      ...(t && !t.isDeleted ? { end: { id: t.id } } : {}),
      ...(lbl ? { label: { text: lbl.originalText ?? lbl.text, fontSize: lbl.fontSize, fontFamily: lbl.fontFamily, strokeColor: lbl.strokeColor } } : {}),
    };
  });
  // Formen ohne ihre Pfeil-Verweise übergeben; convertToExcalidrawElements trägt die Bindungen neu ein
  const arrowIds = new Set(arrows.map((a) => a.id));
  const shapeInput = shapes.map((s) => ({ ...s, boundElements: (s.boundElements ?? []).filter((b) => !arrowIds.has(b.id)) }));
  const out = convertToExcalidrawElements([...shapeInput, ...skeleton] as never, { regenerateIds: false }) as El[];
  const outById = new Map(out.map((e) => [e.id, e]));
  const replaced = new Set<string>();
  const result: El[] = [];
  const oldLabels = new Set(arrows.map((a) => labelOf(a)?.id).filter(Boolean) as string[]);
  for (const e of all) {
    if (arrowIds.has(e.id)) {
      const n = outById.get(e.id)!;
      result.push({ ...n, version: e.version + 2, index: e.index } as El);
      replaced.add(e.id);
      continue;
    }
    if (oldLabels.has(e.id)) { result.push(newElementWith(e as never, { isDeleted: true } as never) as El); continue; }
    if (involved.has(e.id)) {
      const n = outById.get(e.id);
      // nur die Bindungsliste übernehmen, alles andere (Position, Text) bleibt
      const be = [...(e.boundElements ?? []).filter((b) => !arrowIds.has(b.id)), ...(n?.boundElements ?? []).filter((b) => arrowIds.has(b.id))];
      result.push(newElementWith(e as never, { boundElements: be } as never) as El);
      continue;
    }
    result.push(e);
  }
  // neue Beschriftungs-Texte der Pfeile anhängen
  for (const e of out) if (e.type === "text" && (e as ExcalidrawTextElement).containerId && arrowIds.has((e as ExcalidrawTextElement).containerId!) && !replaced.has(e.id)) result.push(e);
  return result;
}

// ---------------------------------------------------------------- Auto-Layout

export function autoLayout(api: Api, mode: LayoutMode, spacing = 1): { moved: number } {
  const sel = selected(api).filter((e) => !e.locked);
  const all = live(api);
  const scope = (sel.length > 1 ? sel : all).filter((e) => isShape(e) && e.type !== "frame" && !isHidden(e) && !e.locked);
  const ids = new Set(scope.map((e) => e.id));
  // gruppierte Elemente bleiben zusammen: pro Gruppe nur das erste Element anordnen, Rest folgt
  const edges = all.filter((e): e is ExcalidrawArrowElement => e.type === "arrow" && !!e.startBinding && !!e.endBinding && ids.has(e.startBinding.elementId) && ids.has(e.endBinding.elementId))
    .map((a) => ({ from: a.startBinding!.elementId, to: a.endBinding!.elementId }));
  if (scope.length < 2) return { moved: 0 };
  const [x1, y1] = getCommonBounds(scope as never);
  const pos = layoutGraph(scope.map((e) => ({ id: e.id, width: e.width, height: e.height })), edges, { mode, gapX: 60 * spacing, gapY: 70 * spacing, origin: { x: x1, y: y1 } });
  // Gruppen-Mitglieder (z. B. Dreieck + Beschriftung) gemeinsam verschieben
  const byId = new Map(all.map((e) => [e.id, e]));
  for (const [id, p] of [...pos]) {
    const e = byId.get(id)!;
    const g = e.groupIds?.[e.groupIds.length - 1];
    if (!g) continue;
    for (const m of all) if (m.id !== id && m.groupIds?.includes(g) && !pos.has(m.id) && !ids.has(m.id)) pos.set(m.id, { x: m.x + p.x - e.x, y: m.y + p.y - e.y });
  }
  moveShapes(api, pos);
  return { moved: pos.size };
}

// ---------------------------------------------------------------- Ausrichten und Verteilen

export type Align = "left" | "hcenter" | "right" | "top" | "vcenter" | "bottom";
export function align(api: Api, how: Align) {
  const sel = selected(api).filter((e) => !e.locked && !(e.type === "text" && (e as ExcalidrawTextElement).containerId) && e.type !== "arrow");
  if (sel.length < 2) return;
  const [x1, y1, x2, y2] = getCommonBounds(sel as never);
  const pos = new Map<string, { x: number; y: number }>();
  for (const e of sel) {
    const p = { x: e.x, y: e.y };
    if (how === "left") p.x = x1; else if (how === "right") p.x = x2 - e.width; else if (how === "hcenter") p.x = (x1 + x2) / 2 - e.width / 2;
    else if (how === "top") p.y = y1; else if (how === "bottom") p.y = y2 - e.height; else p.y = (y1 + y2) / 2 - e.height / 2;
    pos.set(e.id, p);
  }
  moveShapes(api, pos);
}

export function distribute(api: Api, axis: "x" | "y") {
  const sel = selected(api).filter((e) => !e.locked && !(e.type === "text" && (e as ExcalidrawTextElement).containerId) && e.type !== "arrow");
  if (sel.length < 3) return;
  const sorted = [...sel].sort((a, b) => a[axis] - b[axis]);
  const size = (e: El) => (axis === "x" ? e.width : e.height);
  const start = sorted[0][axis];
  const end = sorted[sorted.length - 1][axis] + size(sorted[sorted.length - 1]);
  const total = sorted.reduce((s, e) => s + size(e), 0);
  const gap = (end - start - total) / (sorted.length - 1);
  let cur = start;
  const pos = new Map<string, { x: number; y: number }>();
  for (const e of sorted) { pos.set(e.id, axis === "x" ? { x: cur, y: e.y } : { x: e.x, y: cur }); cur += size(e) + gap; }
  moveShapes(api, pos);
}

/** Position/Größe eines einzelnen Elements setzen (Eigenschaften-Feld) */
export function setGeometry(api: Api, id: string, g: Partial<{ x: number; y: number; width: number; height: number; angle: number }>) {
  const all = api.getSceneElementsIncludingDeleted();
  const e = all.find((x) => x.id === id);
  if (!e) return;
  if (g.x !== undefined || g.y !== undefined) {
    if (g.width === undefined && g.height === undefined && g.angle === undefined) { moveShapes(api, new Map([[id, { x: g.x ?? e.x, y: g.y ?? e.y }]])); return; }
  }
  const upd: Record<string, number> = {};
  for (const [k, v] of Object.entries(g)) if (typeof v === "number" && Number.isFinite(v)) upd[k] = k === "width" || k === "height" ? Math.max(1, v) : v;
  if ((e.type === "line" || e.type === "arrow" || e.type === "freedraw") && (upd.width || upd.height)) {
    const sx = (upd.width ?? e.width) / (e.width || 1), sy = (upd.height ?? e.height) / (e.height || 1);
    (upd as Record<string, unknown>).points = (e as unknown as { points: [number, number][] }).points.map(([px, py]) => [px * sx, py * sy]);
  }
  const next = all.map((x) => (x.id === id ? (newElementWith(x as never, upd as never) as El) : x));
  commit(api, rerouteArrows(next, new Set([id])));
}

// ---------------------------------------------------------------- Ebenen

export function layerOf(e: El): string { return typeof e.customData?.layer === "string" ? (e.customData.layer as string) : "default"; }

export function assignLayer(api: Api, ids: string[], layer: string) {
  const set = new Set(ids);
  // Beschriftungen folgen ihrem Container
  for (const e of api.getSceneElements()) if (e.type === "text" && (e as ExcalidrawTextElement).containerId && set.has((e as ExcalidrawTextElement).containerId!)) set.add(e.id);
  commit(api, api.getSceneElementsIncludingDeleted().map((e) => (set.has(e.id) ? (newElementWith(e as never, { customData: { ...(e.customData ?? {}), layer } } as never) as El) : e)));
}

/** Sichtbarkeit/Sperre einer Ebene auf ihre Elemente anwenden. Versteckt = unsichtbar + nicht auswählbar. */
export function applyLayerState(api: Api, layers: DiagramLayer[]) {
  const byId = new Map(layers.map((l) => [l.id, l]));
  let changed = false;
  const next = api.getSceneElementsIncludingDeleted().map((e) => {
    if (e.isDeleted) return e;
    const l = byId.get(layerOf(e)) ?? byId.get("default");
    if (!l) return e;
    const cd = (e.customData ?? {}) as Record<string, unknown>;
    const wantHidden = !l.visible;
    const wantLocked = !l.visible || l.locked;
    const isH = cd.hidden === true;
    const isL = cd.layerLocked === true;
    if (wantHidden === isH && wantLocked === isL) return e;
    changed = true;
    const upd: Record<string, unknown> = {};
    const ncd: Record<string, unknown> = { ...cd };
    if (wantHidden && !isH) { ncd.hidden = true; ncd.prevOpacity = e.opacity; upd.opacity = 0; }
    if (!wantHidden && isH) { delete ncd.hidden; upd.opacity = typeof cd.prevOpacity === "number" ? cd.prevOpacity : 100; delete ncd.prevOpacity; }
    if (wantLocked && !isL) { ncd.layerLocked = true; ncd.prevLocked = e.locked; upd.locked = true; }
    if (!wantLocked && isL) { delete ncd.layerLocked; upd.locked = cd.prevLocked === true; delete ncd.prevLocked; }
    upd.customData = ncd;
    return newElementWith(e as never, upd as never) as El;
  });
  if (changed) commit(api, next, []);
}

/** Ebene nach vorne/hinten: Elemente der Ebene ans Ende/an den Anfang der Zeichenreihenfolge */
export function moveLayer(api: Api, layer: string, dir: "front" | "back") {
  const all = api.getSceneElementsIncludingDeleted();
  const mine = all.filter((e) => layerOf(e) === layer).map((e) => newElementWith(e as never, {} as never) as El);
  const rest = all.filter((e) => layerOf(e) !== layer);
  commit(api, dir === "front" ? [...rest, ...mine] : [...mine, ...rest]);
}

/** Für Exporte: versteckte Elemente weglassen */
export function exportable(elements: readonly El[]): El[] {
  const hidden = new Set(elements.filter(isHidden).map((e) => e.id));
  return elements.filter((e) => !e.isDeleted && !hidden.has(e.id) && !(e.type === "text" && (e as ExcalidrawTextElement).containerId && hidden.has((e as ExcalidrawTextElement).containerId!)));
}

// ---------------------------------------------------------------- Seiten (Frames)

export function frames(api: Api) { return live(api).filter((e) => e.type === "frame" || e.type === "magicframe"); }

export function addPage(api: Api, name: string, size = { width: 1280, height: 800 }) {
  const fs = frames(api);
  let x = 0, y = 0;
  if (fs.length) { const last = fs[fs.length - 1]; x = last.x + last.width + 120; y = last.y; }
  else {
    const els = live(api);
    if (els.length) { const [, , x2, y2] = getCommonBounds(els as never); void y2; x = x2 + 120; }
  }
  const [f] = convertToExcalidrawElements([{ type: "frame", x, y, width: size.width, height: size.height, name, children: [] }] as never) as El[];
  commit(api, [...api.getSceneElementsIncludingDeleted(), f], [f.id]);
  api.scrollToContent(f, { fitToContent: true, animate: true });
  return f;
}

export function renameFrame(api: Api, id: string, name: string) {
  commit(api, api.getSceneElementsIncludingDeleted().map((e) => (e.id === id ? (newElementWith(e as never, { name } as never) as El) : e)));
}

// ---------------------------------------------------------------- Farben

export type ColorTarget = "fill" | "stroke" | "text";

/** Farbe auf die Auswahl anwenden; ohne Auswahl wird sie die Farbe für neue Formen. Gibt die Anzahl geänderter Elemente zurück. */
export function applyColor(api: Api, target: ColorTarget, color: string): number {
  const sel = selected(api);
  if (!sel.length) {
    const st: Record<string, unknown> = target === "fill"
      ? { currentItemBackgroundColor: color, ...(color !== "transparent" ? { currentItemFillStyle: "solid" } : {}) }
      : { currentItemStrokeColor: color };
    api.updateScene({ appState: st as never, captureUpdate: CaptureUpdateAction.NEVER });
    return 0;
  }
  const ids = new Set(sel.map((e) => e.id));
  // Text-Ziel: eigenständige Texte und die Beschriftungen ausgewählter Formen
  const textIds = new Set<string>();
  if (target === "text") {
    for (const e of sel) {
      if (e.type === "text") textIds.add(e.id);
      for (const b of e.boundElements ?? []) if (b.type === "text") textIds.add(b.id);
    }
  }
  let n = 0;
  const next = api.getSceneElementsIncludingDeleted().map((e) => {
    if (e.isDeleted || e.locked) return e;
    if (target === "text") {
      if (!textIds.has(e.id)) return e;
      n++; return newElementWith(e as never, { strokeColor: color } as never) as El;
    }
    if (!ids.has(e.id)) return e;
    if (target === "fill") {
      if (["text", "arrow", "freedraw", "image", "frame", "magicframe"].includes(e.type)) return e;
      n++; return newElementWith(e as never, { backgroundColor: color, ...(color !== "transparent" ? { fillStyle: "solid" } : {}) } as never) as El;
    }
    if (["image", "frame", "magicframe"].includes(e.type)) return e;
    n++; return newElementWith(e as never, { strokeColor: color } as never) as El;
  });
  if (n) commit(api, next);
  return n;
}
