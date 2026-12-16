// Mindmaps auf der Arbeitsfläche: lesen (inkl. Änderungen von Hand: Text, Farbe, gelöschte Knoten)
// und neu zeichnen. Jede Änderung ist ein einziger Rückgängig-Schritt.
import { convertToExcalidrawElements, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawElement, ExcalidrawTextElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { MINDMAP_META, mindMapToDiagram, noteFromMeta, nodeSize, rootOf, type MindMap, type MindNode } from "../core/mindmap.ts";
import { toSkeleton } from "../core/structured.ts";
import { commit, viewCenter } from "./scene.ts";

type Api = ExcalidrawImperativeAPI;
type El = ExcalidrawElement;

const mapIdOf = (e: El) => (typeof e.customData?.[MINDMAP_META] === "string" ? (e.customData[MINDMAP_META] as string) : null);
const isNode = (e: El) => !!mapIdOf(e) && typeof e.customData?.mindNode === "string";

export interface MindMapInfo { id: string; title: string; count: number; }

/** Alle Mindmaps der Zeichnung (nach Mitte erkannt). */
export function listMindMaps(api: Api): MindMapInfo[] {
  const els = api.getSceneElements();
  const out: MindMapInfo[] = [];
  for (const e of els) {
    if (!isNode(e) || e.customData!.mindParent !== null) continue;
    const id = mapIdOf(e)!;
    if (out.some((m) => m.id === id)) continue;
    const map = readMindMap(api, id);
    if (map) out.push({ id, title: rootOf(map).label, count: map.nodes.length });
  }
  return out;
}

/** Mindmap der aktuellen Auswahl, sonst null. */
export function selectedMindMap(api: Api): string | null {
  const sel = api.getAppState().selectedElementIds;
  const els = api.getSceneElements();
  for (const e of els) if (sel[e.id]) {
    const id = mapIdOf(e) ?? (e.type === "text" && (e as ExcalidrawTextElement).containerId ? mapIdOf(els.find((c) => c.id === (e as ExcalidrawTextElement).containerId) ?? e) : null);
    if (id) return id;
  }
  return null;
}

/** Liest die Mindmap von der Arbeitsfläche. Von Hand geänderte Texte und Farben werden übernommen. */
export function readMindMap(api: Api, mapId: string): (MindMap & { origin: { x: number; y: number }; layer?: string }) | null {
  const els = api.getSceneElements();
  const byId = new Map(els.map((e) => [e.id, e]));
  const shapes = els.filter((e) => isNode(e) && mapIdOf(e) === mapId);
  const root = shapes.find((e) => e.customData!.mindParent === null);
  if (!root) return null;
  const nodeIds = new Set(shapes.map((e) => e.customData!.mindNode as string));
  const rootNode = root.customData!.mindNode as string;
  const nodes: MindNode[] = shapes.map((e) => {
    const cd = e.customData!;
    const t = e.boundElements?.find((b) => b.type === "text");
    const txt = t ? (byId.get(t.id) as ExcalidrawTextElement | undefined) : undefined;
    const raw = (txt?.originalText ?? txt?.text ?? "").trim();
    const stored = String(cd.mindLabel ?? "");
    // unveränderter (nur umbrochener) Text → gespeicherte Beschriftung; sonst die von Hand geänderte
    const label = !raw || raw === nodeSize(stored, cd.mindParent === null).text ? stored : raw.replace(/\s*\n\s*/g, " ");
    const parent = cd.mindParent === null ? null : nodeIds.has(cd.mindParent as string) ? (cd.mindParent as string) : rootNode;
    return { id: cd.mindNode as string, label: label || "…", parent, stroke: e.strokeColor, fill: e.backgroundColor, ...noteFromMeta(cd) };
  });
  nodes.sort((a, b) => (a.parent === null ? -1 : b.parent === null ? 1 : 0));
  const layer = typeof root.customData?.layer === "string" ? (root.customData.layer as string) : undefined;
  return { id: mapId, nodes, origin: { x: root.x, y: root.y }, layer };
}

/**
 * Zeichnet die Mindmap (neu): alte Elemente dieser Mindmap werden gelöscht, neue eingefügt.
 * `highlight`: Knoten, die danach ausgewählt sein sollen (z. B. gerade eingefügte).
 */
export function drawMindMap(api: Api, map: MindMap, opts: { origin?: { x: number; y: number }; layer?: string; highlight?: string[] } = {}) {
  const gen = Math.random().toString(36).slice(2, 8);
  const idFor = (nodeId: string) => `mm-${gen}-${nodeId}`;
  let origin = opts.origin;
  if (!origin) {
    const c = viewCenter(api);
    const s = nodeSize(rootOf(map).label, true);
    origin = { x: Math.round(c.x - s.width / 2), y: Math.round(c.y - s.height / 2) };
  }
  const diagram = mindMapToDiagram(map, origin, idFor);
  if (opts.layer && opts.layer !== "default") { diagram.elements.forEach((e) => (e.layer = opts.layer)); diagram.connections.forEach((c) => (c.layer = opts.layer)); }
  const created = convertToExcalidrawElements(toSkeleton(diagram) as never, { regenerateIds: false }) as El[];

  const all = api.getSceneElementsIncludingDeleted();
  const old = new Set(all.filter((e) => !e.isDeleted && mapIdOf(e) === map.id).map((e) => e.id));
  for (const e of all) if (!e.isDeleted && e.type === "text" && (e as ExcalidrawTextElement).containerId && old.has((e as ExcalidrawTextElement).containerId!)) old.add(e.id);
  const kept = all.map((e) => (old.has(e.id) ? (newElementWith(e as never, { isDeleted: true } as never) as El) : e));
  const select = (opts.highlight ?? []).map(idFor);
  commit(api, [...kept, ...created], select);

  // neue Knoten ins Bild holen, falls sie außerhalb liegen
  const shapes = created.filter((e) => e.type !== "text" && e.type !== "arrow");
  const st = api.getAppState();
  const vx = -st.scrollX, vy = -st.scrollY, vw = st.width / st.zoom.value, vh = st.height / st.zoom.value;
  const outside = shapes.some((e) => e.x < vx || e.y < vy || e.x + e.width > vx + vw || e.y + e.height > vy + vh);
  if (outside) api.scrollToContent(shapes, { fitToViewport: true, viewportZoomFactor: 0.85, animate: true });
  return created;
}
