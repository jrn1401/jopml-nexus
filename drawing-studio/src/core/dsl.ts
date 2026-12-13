// „Text zu Diagramm“: eine kleine, fehlertolerante Schreibweise für Abläufe, Bäume und Mindmaps.
//
//   layout: down            (down | right | tree | mindmap)
//   (START) -> [LOGIN] -> DASHBOARD
//   DASHBOARD -> EINSTELLUNGEN
//   DASHBOARD -> PROJEKTE : öffnet
//   {Eingeloggt?} -> DASHBOARD : ja
//   A <-> B      Doppelpfeil
//   A -- B       Linie ohne Pfeil
//   A ..> B      gestrichelt
//   A ~> B       gebogen
//
// Formen: [Rechteck]  (Abgerundet)  ((Kreis))  {Raute}  <Dreieck>  !Notiz!  sonst abgerundetes Rechteck.
// Eingerückte Listen („- Punkt“) ergeben einen Baum bzw. eine Mindmap.

import type { DiagramConnection, DiagramElement, NexusDiagram, Routing, ShapeKind } from "./structured.ts";
import type { LayoutMode } from "./layout.ts";

const SHAPES: [RegExp, ShapeKind][] = [
  [/^\(\((.+)\)\)$/s, "circle"],
  [/^\((.+)\)$/s, "ellipse"],
  [/^\[(.+)\]$/s, "rectangle"],
  [/^\{(.+)\}$/s, "diamond"],
  [/^<(.+)>$/s, "triangle"],
  [/^!(.+)!$/s, "sticky-note"],
];

const EDGE = /\s*(<->|<-->|-->|->|--|\.\.>|~>|=>)\s*/;

export interface DslResult { diagram: Partial<NexusDiagram> & { elements: DiagramElement[] }; warnings: string[]; }

export function parseDsl(src: string, defaultLayout: LayoutMode = "down"): DslResult {
  const warnings: string[] = [];
  const elements: DiagramElement[] = [];
  const connections: DiagramConnection[] = [];
  const byKey = new Map<string, DiagramElement>();
  let layout: LayoutMode = defaultLayout;
  let n = 0;

  const node = (raw: string): DiagramElement | null => {
    let t = raw.trim();
    if (!t) return null;
    let type: ShapeKind = "rounded-rectangle";
    for (const [re, k] of SHAPES) { const m = t.match(re); if (m) { t = m[1].trim(); type = k; break; } }
    t = t.replace(/\\n/g, "\n");
    const key = t.toLowerCase();
    const have = byKey.get(key);
    if (have) { if (type !== "rounded-rectangle") have.type = type; return have; }
    const e: DiagramElement = { id: `n${++n}`, type, label: t };
    byKey.set(key, e);
    elements.push(e);
    return e;
  };

  const lines = src.replace(/\r/g, "").split("\n");
  const isList = lines.some((l) => /^\s*[-*•]\s+\S/.test(l)) && !lines.some((l) => EDGE.test(l.replace(/^\s*[-*•]\s+/, "")) && /->|--|<->|~>|\.\.>|=>/.test(l));
  if (isList) {
    // Eingerückte Liste → Baum
    const stack: { indent: number; el: DiagramElement }[] = [];
    let explicitLayout = false;
    for (const line of lines) {
      const lm = line.match(/^\s*layout\s*:\s*(\w+)/i);
      if (lm) { layout = toLayout(lm[1], warnings) ?? layout; explicitLayout = true; continue; }
      if (!line.trim() || line.trim().startsWith("#") || line.trim().startsWith("//")) continue;
      const m = line.match(/^(\s*)(?:[-*•]\s+)?(.*)$/)!;
      const indent = m[1].replace(/\t/g, "  ").length + (/^\s*[-*•]/.test(line) ? 1 : 0);
      const el = node(m[2]);
      if (!el) continue;
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      const parent = stack[stack.length - 1];
      if (parent) connections.push({ id: `c${connections.length + 1}`, from: parent.el.id, to: el.id, routing: "curved", endArrow: null });
      stack.push({ indent, el });
    }
    if (!explicitLayout) layout = "mindmap";
    if (layout !== "mindmap") connections.forEach((c) => { c.routing = "orthogonal"; c.endArrow = "arrow"; });
    return { diagram: { elements, connections, layout }, warnings };
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const lm = line.match(/^layout\s*:\s*(\w+)/i);
    if (lm) { layout = toLayout(lm[1], warnings) ?? layout; continue; }
    // Beschriftung am Zeilenende: „A -> B : Text“ (Doppelpunkt mit Leerzeichen davor)
    let label: string | undefined;
    let body = line;
    const lab = body.match(/^(.*\S)\s+:\s+(.+)$/);
    if (lab && EDGE.test(lab[1])) { body = lab[1]; label = lab[2].trim(); }
    const parts = body.split(EDGE);
    if (parts.length === 1) { node(parts[0]); continue; }
    // parts: [node, op, node, op, node ...]
    for (let k = 0; k + 2 < parts.length; k += 2) {
      const a = node(parts[k]);
      const op = parts[k + 1];
      const b = node(parts[k + 2]);
      if (!a || !b) { warnings.push(`Zeile ${i + 1}: Verbindung ohne Ziel.`); continue; }
      const c: DiagramConnection = { id: `c${connections.length + 1}`, from: a.id, to: b.id, routing: routingFor(op, layout), endArrow: "arrow", startArrow: null };
      if (op === "<->" || op === "<-->") c.startArrow = "arrow";
      if (op === "--") c.endArrow = null;
      if (op === "..>" || op === "-->") c.style = { strokeStyle: "dashed" };
      if (label && k + 2 === parts.length - 1) c.label = label;
      connections.push(c);
    }
  }
  if (!elements.length) warnings.push("Keine Elemente gefunden.");
  return { diagram: { elements, connections, layout }, warnings };
}

function routingFor(op: string, layout: LayoutMode): Routing {
  if (op === "~>") return "curved";
  if (op === "=>") return "straight";
  return layout === "mindmap" ? "curved" : "orthogonal";
}

function toLayout(v: string, warnings: string[]): LayoutMode | null {
  const m: Record<string, LayoutMode> = { down: "down", unten: "down", right: "right", rechts: "right", tree: "tree", baum: "tree", mindmap: "mindmap" };
  const r = m[v.toLowerCase()];
  if (!r) warnings.push(`Unbekanntes Layout „${v}“ – verwende down.`);
  return r ?? null;
}
