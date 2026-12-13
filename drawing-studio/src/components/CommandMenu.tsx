// Befehlsmenü (Strg+K): alle Aktionen per Suche erreichbar.
import { useMemo, useState } from "react";
import { Modal } from "./ui.tsx";

export interface Command { id: string; label: string; group: string; hint?: string; run: () => void | Promise<void>; }

export function CommandMenu({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter((c) => words.every((w) => `${c.label} ${c.group}`.toLowerCase().includes(w))).slice(0, 40);
  }, [q, commands]);
  const run = (c: Command | undefined) => { if (!c) return; onClose(); setTimeout(() => void c.run(), 0); };
  return (
    <Modal title="Befehle" onClose={onClose}>
      <input className="ds-input ds-cmd-input" placeholder="Befehl suchen … (z. B. „export“, „layout“, „raster“)" value={q} autoFocus
        onChange={(e) => { setQ(e.target.value); setI(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
          if (e.key === "Enter") { e.preventDefault(); run(list[i]); }
        }} aria-label="Befehl suchen" role="combobox" aria-expanded="true" aria-controls="ds-cmd-list" />
      <ul className="ds-cmd-list" id="ds-cmd-list" role="listbox">
        {list.map((c, k) => (
          <li key={c.id} role="option" aria-selected={k === i}>
            <button type="button" className={k === i ? "is-on" : ""} onMouseEnter={() => setI(k)} onClick={() => run(c)}>
              <span className="ds-cmd-group">{c.group}</span><span className="ds-cmd-label">{c.label}</span>{c.hint ? <kbd>{c.hint}</kbd> : null}
            </button>
          </li>
        ))}
        {!list.length ? <li className="ds-muted">Kein Befehl gefunden.</li> : null}
      </ul>
    </Modal>
  );
}
