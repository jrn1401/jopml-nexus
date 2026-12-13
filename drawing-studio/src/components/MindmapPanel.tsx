// Mindmap-Eingabe: schwebendes Feld über der Arbeitsfläche. Begriff tippen, Enter – er landet
// automatisch am passenden Ast. Mehrere Zeilen (auch eingerückt) lassen sich einfügen.
import { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Network, X, Plus, CornerDownLeft } from "lucide-react";
import { addEntries, createMindMap, rootOf, type Placement } from "../core/mindmap.ts";
import { drawMindMap, listMindMaps, readMindMap, selectedMindMap } from "../lib/mindmapScene.ts";
import { IconButton, toast } from "./ui.tsx";

type Api = ExcalidrawImperativeAPI;
const NEW = "__new__";

export function MindmapPanel({ api, layer, tick, onClose }: { api: Api; layer: string; tick: number; onClose: () => void }) {
  const maps = listMindMaps(api);
  const [mapId, setMapId] = useState<string>(() => selectedMindMap(api) ?? maps[0]?.id ?? NEW);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [log, setLog] = useState<Placement[]>([]);
  const input = useRef<HTMLTextAreaElement>(null);
  void tick; // bei jeder Szenenänderung neu rendern (Liste der Mindmaps)

  // Auswahl einer anderen Mindmap auf der Arbeitsfläche → diese bearbeiten
  const sel = selectedMindMap(api);
  useEffect(() => { if (sel && sel !== mapId) setMapId(sel); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mindmap gelöscht → auf vorhandene oder „neu“ umschalten
  const exists = mapId === NEW || maps.some((m) => m.id === mapId);
  useEffect(() => { if (!exists) setMapId(maps[0]?.id ?? NEW); }, [exists]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { input.current?.focus(); }, [mapId]);

  const create = () => {
    const t = title.trim() || text.split("\n")[0]?.trim();
    if (!t) { toast("Gib zuerst ein Thema für die Mitte ein.", "info"); return; }
    const m = createMindMap(t);
    const rest = title.trim() ? text : text.split("\n").slice(1).join("\n");
    const { map, placements } = rest.trim() ? addEntries(m, rest) : { map: m, placements: [] as Placement[] };
    drawMindMap(api, map, { layer, highlight: [rootOf(map).id] });
    setMapId(map.id);
    setTitle(""); setText("");
    setLog(placements.slice(-4).reverse());
    toast(`Mindmap „${t}“ angelegt`, "ok");
  };

  const add = () => {
    if (mapId === NEW) { create(); return; }
    if (!text.trim()) return;
    const cur = readMindMap(api, mapId);
    if (!cur) { setMapId(NEW); return; }
    const { map, placements } = addEntries(cur, text);
    const fresh = placements.filter((p) => !p.skipped).map((p) => p.nodeId!);
    if (fresh.length) drawMindMap(api, map, { origin: cur.origin, layer: cur.layer, highlight: fresh });
    setText("");
    setLog((l) => [...placements.slice().reverse(), ...l].slice(0, 4));
    if (!fresh.length) toast("Schon in der Mindmap vorhanden", "info");
  };

  const tidy = () => {
    const cur = readMindMap(api, mapId);
    if (cur) { drawMindMap(api, cur, { origin: cur.origin, layer: cur.layer }); toast("Mindmap neu angeordnet", "ok"); }
  };

  return (
    <section className="ds-mm" aria-label="Mindmap-Eingabe">
      <header className="ds-mm-head">
        <Network size={16} aria-hidden="true" />
        <select className="ds-input ds-mm-select" aria-label="Mindmap" value={mapId} onChange={(e) => setMapId(e.target.value)}>
          {maps.map((m) => <option key={m.id} value={m.id}>{m.title} ({m.count})</option>)}
          <option value={NEW}>+ Neue Mindmap …</option>
        </select>
        {mapId !== NEW ? <button type="button" className="ds-btn ds-btn-ghost ds-mm-tidy" onClick={tidy} title="Alle Knoten neu anordnen (z. B. nach Änderungen von Hand)">Anordnen</button> : null}
        <IconButton label="Mindmap-Eingabe schließen" onClick={onClose}><X size={16} /></IconButton>
      </header>
      {mapId === NEW ? (
        <input className="ds-input" aria-label="Thema der Mitte" placeholder="Thema der Mitte, z. B. Sommerfest" value={title} maxLength={120}
          onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); input.current?.focus(); } }} />
      ) : null}
      <div className="ds-mm-row">
        <textarea ref={input} className="ds-input ds-mm-text" rows={text.includes("\n") ? Math.min(6, text.split("\n").length) : 1} aria-label="Begriff eingeben"
          placeholder={mapId === NEW ? "Erste Begriffe (optional) – eine Zeile pro Begriff" : "Begriff eingeben und Enter drücken …"}
          value={text} maxLength={4000} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); add(); } if (e.key === "Escape") onClose(); }} />
        <button type="button" className="ds-btn ds-btn-primary" onClick={add} aria-label={mapId === NEW ? "Mindmap anlegen" : "Einfügen"}>
          {mapId === NEW ? <><Plus size={16} />Anlegen</> : <><CornerDownLeft size={16} />Einfügen</>}
        </button>
      </div>
      {log.length ? (
        <ul className="ds-mm-log" aria-label="Zuletzt eingeordnet">
          {log.map((p, i) => <li key={i} className={p.skipped ? "is-skip" : ""}><b>{p.label}</b> → {p.parentLabel} <small>{p.reason}</small></li>)}
        </ul>
      ) : (
        <p className="ds-mm-hint">Wird automatisch eingeordnet: passende Wörter, Termine, Beträge, Aufgaben, Fragen, Ideen. Gezielt: <code>Oberbegriff &gt; Begriff</code> oder <code>Oberbegriff: Begriff</code>. Umschalt+Enter für mehrere Zeilen, Einrückung = Unterpunkt.</p>
      )}
    </section>
  );
}
