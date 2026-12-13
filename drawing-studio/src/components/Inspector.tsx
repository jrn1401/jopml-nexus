// Rechte Leiste: Element (Position, Größe, Ebene, Anordnen, Ausrichten, Auto-Layout), Ebenen, Seiten, Ansicht.
// Farben, Strichstärke, Schrift und Pfeiltyp stellt Excalidraws eigene Stil-Palette ein (direkt daneben).
import { useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { Eye, EyeOff, Lock, Unlock, Plus, Trash2, ChevronUp, ChevronDown, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal, BringToFront, SendToBack, Group, Ungroup, Copy, Network, GitBranch, Workflow, Waypoints, Frame, Columns3, Rows3, Check } from "lucide-react";
import type { DrawingDoc, DrawingContent } from "../core/doc.ts";
import type { DiagramLayer } from "../core/structured.ts";
import { addPage, align, assignLayer, autoLayout, distribute, frames, layerOf, moveLayer, renameFrame, setGeometry } from "../lib/scene.ts";
import { actions } from "../lib/keys.ts";
import { IconButton, Segmented, Switch, toast } from "./ui.tsx";
import { ColorPanel } from "./Colors.tsx";

type Api = ExcalidrawImperativeAPI;
type Tab = "element" | "layers" | "pages" | "view";

const NAMES: Record<string, string> = { rectangle: "Rechteck", ellipse: "Ellipse", diamond: "Raute", arrow: "Pfeil", line: "Linie", freedraw: "Freihand", text: "Text", image: "Bild", frame: "Seite", embeddable: "Einbettung" };
const BACKGROUNDS = ["#ffffff", "#f8f9fa", "#f5faff", "#fffce8", "#fdf8f6", "#121212", "#1e1e1e"];

export function Inspector({ api, selection, doc, onMeta }: { api: Api; tick: number; selection: readonly ExcalidrawElement[]; doc: DrawingDoc; onMeta: (m: DrawingContent["meta"]) => void }) {
  const [tab, setTab] = useState<Tab>("element");
  return (
    <div className="ds-insp">
      <Segmented label="Bereich" value={tab} onChange={setTab} options={[{ value: "element", label: "Element" }, { value: "layers", label: "Ebenen" }, { value: "pages", label: "Seiten" }, { value: "view", label: "Ansicht" }]} />
      {tab === "element" ? <ElementTab api={api} sel={selection} doc={doc} /> : tab === "layers" ? <LayersTab api={api} doc={doc} onMeta={onMeta} sel={selection} /> : tab === "pages" ? <PagesTab api={api} /> : <ViewTab api={api} />}
    </div>
  );
}

function Num({ label, value, onCommit, step = 1 }: { label: string; value: number; onCommit: (v: number) => void; step?: number }) {
  return (
    <label className="ds-num"><span>{label}</span>
      <input type="number" step={step} defaultValue={Math.round(value * 10) / 10} key={Math.round(value * 10)} inputMode="decimal"
        onBlur={(e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v) && Math.abs(v - value) > 0.05) onCommit(v); }}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
    </label>
  );
}

function ElementTab({ api, sel, doc }: { api: Api; sel: readonly ExcalidrawElement[]; doc: DrawingDoc }) {
  const real = sel.filter((e) => !(e.type === "text" && (e as { containerId?: string }).containerId));
  const layout = (m: "down" | "right" | "tree" | "mindmap") => { const r = autoLayout(api, m); toast(r.moved ? `${r.moved} Elemente angeordnet – Rückgängig mit Strg+Z` : "Für Auto-Layout mindestens zwei Formen (mit Pfeilen verbunden) auswählen oder zeichnen.", r.moved ? "ok" : "info"); };
  const LayoutButtons = (
    <div className="ds-insp-grid4">
      <IconButton label="Ablauf nach unten" onClick={() => layout("down")}><Workflow size={18} /></IconButton>
      <IconButton label="Ablauf nach rechts" onClick={() => layout("right")}><Waypoints size={18} /></IconButton>
      <IconButton label="Baum / Organigramm" onClick={() => layout("tree")}><GitBranch size={18} /></IconButton>
      <IconButton label="Mindmap" onClick={() => layout("mindmap")}><Network size={18} /></IconButton>
    </div>
  );
  if (!real.length) {
    const count = api.getSceneElements().filter((e) => !(e.type === "text" && (e as { containerId?: string }).containerId)).length;
    return (
      <div className="ds-insp-sec">
        <p className="ds-muted">Nichts ausgewählt. {count} {count === 1 ? "Element" : "Elemente"} auf der Arbeitsfläche.</p>
        <h4>Automatisch anordnen</h4>
        <p className="ds-muted small">Ordnet alle mit Pfeilen verbundenen Formen an. Pfeile wandern mit.</p>
        {LayoutButtons}
        <ColorPanel api={api} hasSelection={false} />
        <h4>Tipps</h4>
        <ul className="ds-tips">
          <li>Pfeil von einer Form zur anderen ziehen → die Verbindung haftet und folgt beim Verschieben.</li>
          <li>Doppelklick auf eine Form oder einen Pfeil → Text eingeben.</li>
          <li>Mehrere Elemente: mit gedrückter Umschalttaste klicken oder einen Rahmen aufziehen.</li>
        </ul>
      </div>
    );
  }
  const one = real.length === 1 ? real[0] : null;
  const locked = real.every((e) => e.locked);
  const layers = doc.content.meta.layers;
  const layerIds = new Set(real.map(layerOf));
  return (
    <div className="ds-insp-sec">
      <p className="ds-insp-head">{one ? NAMES[one.type] ?? one.type : `${real.length} Elemente`}{one?.customData?.nexusKind === "sticky-note" ? " · Haftnotiz" : one?.customData?.nexusKind === "triangle" ? " · Dreieck" : ""}</p>
      {one ? (
        <div className="ds-insp-grid2">
          <Num label="X" value={one.x} onCommit={(v) => setGeometry(api, one.id, { x: v })} />
          <Num label="Y" value={one.y} onCommit={(v) => setGeometry(api, one.id, { y: v })} />
          <Num label="B" value={one.width} onCommit={(v) => setGeometry(api, one.id, { width: v })} />
          <Num label="H" value={one.height} onCommit={(v) => setGeometry(api, one.id, { height: v })} />
          <Num label="Winkel °" value={(one.angle * 180) / Math.PI} onCommit={(v) => setGeometry(api, one.id, { angle: (v * Math.PI) / 180 })} />
        </div>
      ) : null}
      <ColorPanel api={api} hasSelection />
      <h4>Ebene</h4>
      <select className="ds-input" aria-label="Ebene" value={layerIds.size === 1 ? [...layerIds][0] : ""} onChange={(e) => e.target.value && assignLayer(api, real.map((x) => x.id), e.target.value)}>
        {layerIds.size !== 1 ? <option value="">– gemischt –</option> : null}
        {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      <h4>Anordnen</h4>
      <div className="ds-insp-grid4">
        <IconButton label="Ganz nach vorne (Strg+Umschalt+])" onClick={actions.bringToFront}><BringToFront size={18} /></IconButton>
        <IconButton label="Ganz nach hinten (Strg+Umschalt+[)" onClick={actions.sendToBack}><SendToBack size={18} /></IconButton>
        <IconButton label="Eine Ebene nach vorne (Strg+])" onClick={actions.bringForward}><ChevronUp size={18} /></IconButton>
        <IconButton label="Eine Ebene nach hinten (Strg+[)" onClick={actions.sendBackward}><ChevronDown size={18} /></IconButton>
        <IconButton label="Gruppieren (Strg+G)" onClick={actions.group} disabled={real.length < 2}><Group size={18} /></IconButton>
        <IconButton label="Gruppe lösen (Strg+Umschalt+G)" onClick={actions.ungroup} disabled={!real.some((e) => e.groupIds.length)}><Ungroup size={18} /></IconButton>
        <IconButton label="Duplizieren (Strg+D)" onClick={actions.duplicate}><Copy size={18} /></IconButton>
        <IconButton label={locked ? "Entsperren" : "Sperren (Strg+Umschalt+L)"} active={locked} onClick={actions.lock}>{locked ? <Lock size={18} /> : <Unlock size={18} />}</IconButton>
      </div>
      {real.length >= 2 ? (
        <>
          <h4>Ausrichten</h4>
          <div className="ds-insp-grid4 is-6">
            <IconButton label="Links ausrichten" onClick={() => align(api, "left")}><AlignStartVertical size={18} /></IconButton>
            <IconButton label="Horizontal zentrieren" onClick={() => align(api, "hcenter")}><AlignCenterVertical size={18} /></IconButton>
            <IconButton label="Rechts ausrichten" onClick={() => align(api, "right")}><AlignEndVertical size={18} /></IconButton>
            <IconButton label="Oben ausrichten" onClick={() => align(api, "top")}><AlignStartHorizontal size={18} /></IconButton>
            <IconButton label="Vertikal zentrieren" onClick={() => align(api, "vcenter")}><AlignCenterHorizontal size={18} /></IconButton>
            <IconButton label="Unten ausrichten" onClick={() => align(api, "bottom")}><AlignEndHorizontal size={18} /></IconButton>
          </div>
          {real.length >= 3 ? (
            <div className="ds-insp-grid2">
              <button type="button" className="ds-btn ds-btn-default" onClick={() => distribute(api, "x")}><Columns3 size={16} />Waagerecht verteilen</button>
              <button type="button" className="ds-btn ds-btn-default" onClick={() => distribute(api, "y")}><Rows3 size={16} />Senkrecht verteilen</button>
            </div>
          ) : null}
          <h4>Automatisch anordnen</h4>
          {LayoutButtons}
        </>
      ) : null}
      <button type="button" className="ds-btn ds-btn-danger ds-full-w" onClick={actions.remove}><Trash2 size={16} />Löschen</button>
    </div>
  );
}

function LayersTab({ api, doc, onMeta, sel }: { api: Api; doc: DrawingDoc; onMeta: (m: DrawingContent["meta"]) => void; sel: readonly ExcalidrawElement[] }) {
  const meta = doc.content.meta;
  const active = meta.activeLayer ?? "default";
  const counts = new Map<string, number>();
  for (const e of api.getSceneElements()) counts.set(layerOf(e), (counts.get(layerOf(e)) ?? 0) + 1);
  const set = (layers: DiagramLayer[], activeLayer = active) => onMeta({ ...meta, layers, activeLayer });
  const upd = (id: string, p: Partial<DiagramLayer>) => set(meta.layers.map((l) => (l.id === id ? { ...l, ...p } : l)));
  const add = () => { const id = `L${Date.now().toString(36)}`; set([...meta.layers, { id, name: `Ebene ${meta.layers.length + 1}`, visible: true, locked: false }], id); };
  const remove = (id: string) => {
    if (id === "default") return;
    const ids = api.getSceneElements().filter((e) => layerOf(e) === id).map((e) => e.id);
    if (ids.length) { set(meta.layers.map((l) => (l.id === id ? { ...l, visible: true, locked: false } : l))); setTimeout(() => { assignLayer(api, ids, "default"); set(meta.layers.filter((l) => l.id !== id), active === id ? "default" : active); }, 0); }
    else set(meta.layers.filter((l) => l.id !== id), active === id ? "default" : active);
  };
  const order = (id: string, dir: -1 | 1) => {
    const i = meta.layers.findIndex((l) => l.id === id);
    const j = i + dir;
    if (j < 0 || j >= meta.layers.length) return;
    const ls = [...meta.layers]; [ls[i], ls[j]] = [ls[j], ls[i]];
    set(ls);
    // Zeichenreihenfolge: spätere Ebenen liegen oben
    for (const l of ls) moveLayer(api, l.id, "front");
  };
  return (
    <div className="ds-insp-sec">
      <p className="ds-muted small">Neue Elemente landen in der aktiven Ebene (●). Unten in der Liste = ganz hinten.</p>
      <ul className="ds-layers">
        {[...meta.layers].reverse().map((l) => (
          <li key={l.id} className={l.id === active ? "is-active" : ""}>
            <button type="button" className="ds-layer-active" aria-label={`${l.name} aktiv setzen`} aria-pressed={l.id === active} onClick={() => set(meta.layers, l.id)}>{l.id === active ? <Check size={14} /> : null}</button>
            <input className="ds-layer-name" defaultValue={l.name} aria-label="Ebenenname" onBlur={(e) => e.target.value.trim() && e.target.value !== l.name && upd(l.id, { name: e.target.value.trim().slice(0, 60) })} />
            <span className="ds-muted small">{counts.get(l.id) ?? 0}</span>
            <IconButton label={l.visible ? "Ausblenden" : "Einblenden"} onClick={() => upd(l.id, { visible: !l.visible })}>{l.visible ? <Eye size={15} /> : <EyeOff size={15} />}</IconButton>
            <IconButton label={l.locked ? "Entsperren" : "Sperren"} active={l.locked} onClick={() => upd(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={15} /> : <Unlock size={15} />}</IconButton>
            <IconButton label="Nach oben" onClick={() => order(l.id, 1)}><ChevronUp size={15} /></IconButton>
            <IconButton label="Nach unten" onClick={() => order(l.id, -1)}><ChevronDown size={15} /></IconButton>
            {l.id !== "default" ? <IconButton label="Ebene löschen (Inhalt wandert in Ebene 1)" onClick={() => remove(l.id)}><Trash2 size={15} /></IconButton> : null}
          </li>
        ))}
      </ul>
      <button type="button" className="ds-btn ds-btn-default ds-full-w" onClick={add}><Plus size={16} />Neue Ebene</button>
      {sel.length ? <button type="button" className="ds-btn ds-btn-default ds-full-w" onClick={() => assignLayer(api, sel.map((e) => e.id), active)}>Auswahl in aktive Ebene verschieben</button> : null}
    </div>
  );
}

function PagesTab({ api }: { api: Api }) {
  const fs = frames(api);
  return (
    <div className="ds-insp-sec">
      <p className="ds-muted small">Seiten sind Arbeitsflächen (Frames) auf der unendlichen Leinwand. Sie werden im PDF zu Seiten und beim Präsentieren nacheinander gezeigt.</p>
      <ul className="ds-pages">
        {fs.map((f, i) => (
          <li key={f.id}>
            <button type="button" className="ds-page-go" onClick={() => api.scrollToContent(f, { fitToContent: true, animate: true })}><Frame size={15} /><span>{i + 1}</span></button>
            <input className="ds-layer-name" defaultValue={(f as { name?: string | null }).name ?? `Seite ${i + 1}`} aria-label="Seitenname" onBlur={(e) => renameFrame(api, f.id, e.target.value.trim() || `Seite ${i + 1}`)} />
          </li>
        ))}
      </ul>
      <div className="ds-insp-grid2">
        <button type="button" className="ds-btn ds-btn-default" onClick={() => addPage(api, `Seite ${fs.length + 1}`)}><Plus size={16} />Querformat</button>
        <button type="button" className="ds-btn ds-btn-default" onClick={() => addPage(api, `Handy ${fs.length + 1}`, { width: 390, height: 844 })}><Plus size={16} />Handy</button>
        <button type="button" className="ds-btn ds-btn-default" onClick={() => addPage(api, `A4 ${fs.length + 1}`, { width: 794, height: 1123 })}><Plus size={16} />A4 hoch</button>
        <button type="button" className="ds-btn ds-btn-default" onClick={() => addPage(api, `Tablet ${fs.length + 1}`, { width: 1180, height: 820 })}><Plus size={16} />Tablet</button>
      </div>
    </div>
  );
}

function ViewTab({ api }: { api: Api }) {
  const st = api.getAppState();
  const setA = (a: Record<string, unknown>) => api.updateScene({ appState: a as never, captureUpdate: CaptureUpdateAction.NEVER });
  return (
    <div className="ds-insp-sec">
      <Switch checked={st.gridModeEnabled} onChange={(v) => setA({ gridModeEnabled: v })} label="Raster & am Raster einrasten" />
      {st.gridModeEnabled ? <Segmented label="Rastergröße" value={String(st.gridSize)} onChange={(v) => setA({ gridSize: Number(v) })} options={[{ value: "10", label: "10" }, { value: "20", label: "20" }, { value: "40", label: "40" }]} /> : null}
      <Switch checked={st.objectsSnapModeEnabled} onChange={(v) => setA({ objectsSnapModeEnabled: v })} label="Ausrichtungshilfen (an Objekten einrasten)" />
      <Switch checked={st.penMode} onChange={(v) => setA({ penMode: v })} label="Nur Stift zeichnet (Handballen-Schutz)" />
      <h4>Canvas</h4>
      <Segmented label="Canvas" value={st.theme} onChange={(v) => setA({ theme: v })} options={[{ value: "light", label: "Hell" }, { value: "dark", label: "Dunkel" }]} />
      <h4>Hintergrund</h4>
      <div className="ds-swatches">
        {BACKGROUNDS.map((c) => <button key={c} type="button" className={`ds-swatch${st.viewBackgroundColor === c ? " is-on" : ""}`} style={{ background: c }} aria-label={`Hintergrund ${c}`} onClick={() => setA({ viewBackgroundColor: c })} />)}
        <label className="ds-swatch is-custom" title="Eigene Farbe"><input type="color" value={/^#[0-9a-f]{6}$/i.test(st.viewBackgroundColor) ? st.viewBackgroundColor : "#ffffff"} onChange={(e) => setA({ viewBackgroundColor: e.target.value })} aria-label="Eigene Hintergrundfarbe" /></label>
      </div>
    </div>
  );
}
