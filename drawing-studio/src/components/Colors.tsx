// Erweiterte Farbpalette für die Eigenschaften-Leiste: mehrere Paletten (Nexus/Overlay, Kräftig,
// Pastell, Dunkel, Neon), eigene Farbe per Farbwähler oder Hex-Code, zuletzt verwendete Farben.
// Wirkt auf Fläche, Linie oder Text der Auswahl – ohne Auswahl auf neue Formen.
import { useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { applyColor, type ColorTarget } from "../lib/scene.ts";
import { Segmented, toast } from "./ui.tsx";

export const PALETTES: { name: string; colors: string[] }[] = [
  { name: "Nexus & Overlay", colors: ["#0d0e11", "#17181d", "#1d1f25", "#262830", "#ecebe7", "#9a9890", "#e2a65b", "#c98c42", "#6cc28a", "#79a8ff", "#e0675f", "#b197fc", "#7d8090", "#2a2218", "#1e2a44", "#1c3326"] },
  { name: "Kräftig", colors: ["#e03131", "#f76707", "#f59f00", "#fab005", "#82c91e", "#40c057", "#12b886", "#15aabf", "#228be6", "#4c6ef5", "#7950f2", "#be4bdb", "#e64980", "#a0522d", "#495057", "#000000"] },
  { name: "Pastell", colors: ["#ffc9c9", "#ffd8a8", "#ffec99", "#fff3bf", "#d8f5a2", "#b2f2bb", "#96f2d7", "#99e9f2", "#a5d8ff", "#bac8ff", "#d0bfff", "#eebefa", "#fcc2d7", "#e9ecef", "#f8f9fa", "#ffffff"] },
  { name: "Dunkel", colors: ["#1a1b1e", "#212529", "#343a40", "#495057", "#7a4a14", "#5c3d0d", "#2b8a3e", "#0b7285", "#1864ab", "#364fc7", "#5f3dc4", "#862e9c", "#a61e4d", "#c92a2a", "#6b2c2c", "#0d0e11"] },
  { name: "Neon", colors: ["#39ff14", "#00f5ff", "#ff00e5", "#fff700", "#ff6b00", "#7c4dff", "#00ff9c", "#ff1744"] },
];

const recent: string[] = [];
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function ColorPanel({ api, hasSelection }: { api: ExcalidrawImperativeAPI; hasSelection: boolean }) {
  const [target, setTarget] = useState<ColorTarget>("fill");
  const [hex, setHex] = useState("#e2a65b");
  const [, force] = useState(0);
  const use = (c: string) => {
    const n = applyColor(api, target, c);
    if (c !== "transparent") { const i = recent.indexOf(c); if (i >= 0) recent.splice(i, 1); recent.unshift(c); recent.length = Math.min(recent.length, 8); }
    if (!hasSelection) toast(`Farbe für neue Formen gesetzt (${target === "fill" ? "Fläche" : target === "stroke" ? "Linie" : "Text"})`, "ok");
    else if (!n) toast(target === "text" ? "Die Auswahl hat keinen Text." : target === "fill" ? "Die Auswahl hat keine Fläche (z. B. Text oder Pfeil)." : "Nichts geändert", "info");
    force((x) => x + 1);
  };
  const Swatch = ({ c }: { c: string }) => (
    <button type="button" className={`ds-swatch${c === "transparent" ? " is-none" : ""}`} style={c === "transparent" ? undefined : { background: c }} title={c === "transparent" ? "Keine Füllung" : c}
      aria-label={c === "transparent" ? "Keine Füllung" : `Farbe ${c}`} onClick={() => use(c)} />
  );
  return (
    <div className="ds-colors">
      <h4>Farben {hasSelection ? null : <small className="ds-muted">für neue Formen</small>}</h4>
      <Segmented label="Farbe anwenden auf" value={target} onChange={setTarget} options={[{ value: "fill", label: "Fläche" }, { value: "stroke", label: "Linie" }, { value: "text", label: "Text" }]} />
      {recent.length ? <div className="ds-pal"><span>Zuletzt</span><div className="ds-swatches">{recent.map((c) => <Swatch key={c} c={c} />)}</div></div> : null}
      {PALETTES.map((p) => (
        <div className="ds-pal" key={p.name}><span>{p.name}</span>
          <div className="ds-swatches">{target === "fill" && p.name === "Nexus & Overlay" ? <Swatch c="transparent" /> : null}{p.colors.map((c) => <Swatch key={c} c={c} />)}</div>
        </div>
      ))}
      <div className="ds-pal-custom">
        <input type="color" aria-label="Eigene Farbe wählen" value={HEX.test(hex) && hex.length === 7 ? hex : "#000000"} onChange={(e) => setHex(e.target.value)} />
        <input className="ds-input" aria-label="Hex-Farbcode" value={hex} maxLength={7} spellCheck={false} onChange={(e) => setHex(e.target.value.trim())}
          onKeyDown={(e) => { if (e.key === "Enter" && HEX.test(hex)) use(hex.toLowerCase()); }} />
        <button type="button" className="ds-btn ds-btn-default" disabled={!HEX.test(hex)} onClick={() => use(hex.toLowerCase())}>Anwenden</button>
      </div>
    </div>
  );
}
