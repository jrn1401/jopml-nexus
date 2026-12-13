// Linke Werkzeugleiste. Excalidraws eigene Werkzeugleiste ist ausgeblendet; diese Leiste steuert
// dieselben Werkzeuge über die API und ergänzt Nexus-Werkzeuge (Dreieck, Haftnotiz, Verbindung, Doppelpfeil).
import { useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { CaptureUpdateAction, convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { MousePointer2, Hand, PenLine, Eraser, Minus, MoveUpRight, MoveHorizontal, Square, RectangleHorizontal, Circle, Diamond, Triangle, Type, StickyNote, Image as ImageIcon, Waypoints, Shapes, Frame, Pointer, Wand2, LayoutTemplate, Library, Spline, Blocks, Network } from "lucide-react";
import { insertSticky, insertTriangle, commit, viewCenter } from "../lib/scene.ts";
import { fileToDataURL } from "../lib/exporters.ts";
import { pickFiles } from "../lib/platform.ts";
import { toastError } from "./ui.tsx";

type Api = ExcalidrawImperativeAPI;
type ToolId = "selection" | "hand" | "freedraw" | "eraser" | "line" | "arrow" | "double" | "connector" | "curve" | "rectangle" | "rounded" | "ellipse" | "diamond" | "triangle" | "text" | "sticky" | "image" | "frame" | "laser";

interface ToolDef { id: ToolId; label: string; key?: string; icon: React.ReactNode; }
const MAIN: ToolDef[] = [
  { id: "selection", label: "Auswahl", key: "V", icon: <MousePointer2 size={19} /> },
  { id: "hand", label: "Verschieben", key: "H", icon: <Hand size={19} /> },
  { id: "freedraw", label: "Stift", key: "P", icon: <PenLine size={19} /> },
  { id: "eraser", label: "Radierer", key: "E", icon: <Eraser size={19} /> },
  { id: "line", label: "Linie", key: "L", icon: <Minus size={19} /> },
  { id: "arrow", label: "Pfeil", key: "A", icon: <MoveUpRight size={19} /> },
  { id: "connector", label: "Verbindung (rechtwinklig, haftet an Formen)", icon: <Waypoints size={19} /> },
  { id: "rectangle", label: "Rechteck", key: "R", icon: <Square size={19} /> },
  { id: "ellipse", label: "Kreis / Ellipse", key: "O", icon: <Circle size={19} /> },
  { id: "text", label: "Text", key: "T", icon: <Type size={19} /> },
  { id: "sticky", label: "Haftnotiz", icon: <StickyNote size={19} /> },
  { id: "image", label: "Bild", icon: <ImageIcon size={19} /> },
];
const MORE: ToolDef[] = [
  { id: "rounded", label: "Abgerundetes Rechteck", icon: <RectangleHorizontal size={18} /> },
  { id: "diamond", label: "Raute", key: "D", icon: <Diamond size={18} /> },
  { id: "triangle", label: "Dreieck", icon: <Triangle size={18} /> },
  { id: "double", label: "Doppelpfeil", icon: <MoveHorizontal size={18} /> },
  { id: "curve", label: "Gebogene Verbindung", icon: <Spline size={18} /> },
  { id: "frame", label: "Seite / Arbeitsfläche", key: "F", icon: <Frame size={18} /> },
  { id: "laser", label: "Laserpointer", key: "K", icon: <Pointer size={18} /> },
];

export function ToolRail({ api, activeLayer, onDiagram, onTemplates, onComponents, onMindmap }: { api: Api; tick: number; activeLayer: string; onDiagram: () => void; onTemplates: () => void; onComponents: () => void; onMindmap: () => void }) {
  const variant = useRef<ToolId | null>(null);
  const [more, setMore] = useState(false);
  const st = api.getAppState();
  const t = st.activeTool.type;
  const current: ToolId = (() => {
    if (variant.current && toolType(variant.current) === t) return variant.current;
    if (t === "arrow") return st.currentItemArrowType === "elbow" ? "connector" : st.currentItemStartArrowhead ? "double" : st.currentItemArrowType === "round" ? "curve" : "arrow";
    if (t === "rectangle") return "rectangle";
    return (t as ToolId) ?? "selection";
  })();

  const select = async (id: ToolId) => {
    variant.current = id;
    setMore(false);
    const style = { stroke: st.currentItemStrokeColor, fill: st.currentItemBackgroundColor };
    try {
      switch (id) {
        case "sticky": insertSticky(api, activeLayer); api.setActiveTool({ type: "selection" }); return;
        case "triangle": insertTriangle(api, style, activeLayer); api.setActiveTool({ type: "selection" }); return;
        case "image": await insertImages(api, activeLayer); return;
        case "rectangle": case "rounded":
          api.updateScene({ appState: { currentItemRoundness: id === "rounded" ? "round" : "sharp" }, captureUpdate: CaptureUpdateAction.NEVER }); break;
        case "arrow": api.updateScene({ appState: { currentItemArrowType: "sharp", currentItemStartArrowhead: null, currentItemEndArrowhead: "arrow" }, captureUpdate: CaptureUpdateAction.NEVER }); break;
        case "double": api.updateScene({ appState: { currentItemArrowType: "sharp", currentItemStartArrowhead: "arrow", currentItemEndArrowhead: "arrow" }, captureUpdate: CaptureUpdateAction.NEVER }); break;
        case "connector": api.updateScene({ appState: { currentItemArrowType: "elbow", currentItemStartArrowhead: null, currentItemEndArrowhead: "arrow" }, captureUpdate: CaptureUpdateAction.NEVER }); break;
        case "curve": api.updateScene({ appState: { currentItemArrowType: "round", currentItemStartArrowhead: null, currentItemEndArrowhead: "arrow" }, captureUpdate: CaptureUpdateAction.NEVER }); break;
      }
      api.setActiveTool({ type: toolType(id) as never });
    } catch (e) { toastError(e); }
  };

  const moreActive = MORE.some((m) => m.id === current);
  return (
    <nav className="ds-rail" aria-label="Werkzeuge">
      {MAIN.map((d) => <Tool key={d.id} d={d} on={current === d.id} select={select} />)}
      <div className="ds-rail-more">
        <button type="button" className={`ds-tool${moreActive ? " is-active" : ""}`} aria-expanded={more} aria-haspopup="true" title="Weitere Werkzeuge" aria-label="Weitere Werkzeuge" onClick={() => setMore((m) => !m)}>
          {moreActive ? MORE.find((m) => m.id === current)!.icon : <Shapes size={19} />}
        </button>
        {more ? (
          <div className="ds-rail-pop" role="menu">
            {MORE.map((d) => (
              <button key={d.id} type="button" role="menuitem" className={`ds-pop-tool${current === d.id ? " is-active" : ""}`} onClick={() => select(d.id)}>
                {d.icon}<span>{d.label}</span>{d.key ? <kbd>{d.key}</kbd> : null}
              </button>
            ))}
            <div className="ds-menu-sep" />
            <button type="button" role="menuitem" className="ds-pop-tool" onClick={() => { setMore(false); onDiagram(); }}><Wand2 size={18} /><span>Diagramm aus Text / Mermaid</span></button>
            <button type="button" role="menuitem" className="ds-pop-tool" onClick={() => { setMore(false); onTemplates(); }}><LayoutTemplate size={18} /><span>Vorlagen</span></button>
            <button type="button" role="menuitem" className="ds-pop-tool" onClick={() => { setMore(false); onComponents(); }}><Blocks size={18} /><span>Komponenten</span></button>
            <button type="button" role="menuitem" className="ds-pop-tool" onClick={() => { setMore(false); onMindmap(); }}><Network size={18} /><span>Mindmap-Eingabe</span></button>
            <button type="button" role="menuitem" className="ds-pop-tool" onClick={() => { setMore(false); api.toggleSidebar({ name: "default", tab: "library", force: true }); }}><Library size={18} /><span>Bibliothek (eigene Elemente)</span></button>
          </div>
        ) : null}
      </div>
    </nav>
  );
}

function Tool({ d, on, select }: { d: ToolDef; on: boolean; select: (id: ToolId) => void }) {
  return (
    <button type="button" className={`ds-tool${on ? " is-active" : ""}`} aria-pressed={on} title={d.key ? `${d.label} (${d.key})` : d.label} aria-label={d.label} data-tool={d.id} onClick={() => select(d.id)}>
      {d.icon}
    </button>
  );
}

function toolType(id: ToolId): string {
  switch (id) {
    case "rounded": return "rectangle";
    case "double": case "connector": case "curve": return "arrow";
    case "sticky": case "triangle": case "image": return "selection";
    default: return id;
  }
}

/** Bilder einfügen (verkleinert große Bilder auf max. 1600 px, damit Dokumente schlank bleiben). */
export async function insertImages(api: Api, layer: string, files?: File[]) {
  const list = files ?? (await pickFiles("image/png,image/jpeg,image/webp,image/gif,image/svg+xml", true));
  if (!list.length) return;
  const c = viewCenter(api);
  const els = [];
  let off = 0;
  for (const f of list) {
    const { dataURL, width, height, mimeType } = await prepareImage(f);
    const id = `img-${crypto.randomUUID()}`;
    api.addFiles([{ id: id as never, dataURL: dataURL as never, mimeType: mimeType as never, created: Date.now() }]);
    const scale = Math.min(1, 640 / Math.max(width, height));
    const [el] = convertToExcalidrawElements([{ type: "image", fileId: id as never, x: c.x - (width * scale) / 2 + off, y: c.y - (height * scale) / 2 + off, width: width * scale, height: height * scale, ...(layer !== "default" ? { customData: { layer } } : {}) }] as never);
    els.push(el);
    off += 30;
  }
  commit(api, [...api.getSceneElementsIncludingDeleted(), ...els], els.map((e) => e.id));
  api.setActiveTool({ type: "selection" });
}

async function prepareImage(f: File): Promise<{ dataURL: string; width: number; height: number; mimeType: string }> {
  const raw = await fileToDataURL(f);
  const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`„${f.name}“ ist kein lesbares Bild.`)); i.src = raw; });
  const w = img.naturalWidth || 400, h = img.naturalHeight || 300;
  const max = 1600;
  if (f.type === "image/svg+xml" || f.type === "image/gif" || (Math.max(w, h) <= max && f.size < 900_000)) return { dataURL: raw, width: w, height: h, mimeType: f.type || "image/png" };
  const s = Math.min(1, max / Math.max(w, h));
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * s); cv.height = Math.round(h * s);
  cv.getContext("2d")!.drawImage(img, 0, 0, cv.width, cv.height);
  const type = f.type === "image/png" ? "image/png" : "image/jpeg";
  return { dataURL: cv.toDataURL(type, 0.86), width: cv.width, height: cv.height, mimeType: type };
}
