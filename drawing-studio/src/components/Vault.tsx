// Ideen-Vault: Mindmap + Obsidian-Vault + Wissensgraph in einem.
// Unten Ideen eintippen → automatisch eingeordnet, verknüpft und gespeichert (Gerät + Nexus).
// Oben: Graph oder Liste, rechts die gewählte Idee mit Notiz, Status, Schlagwörtern.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bot, CornerDownLeft, Download, FolderSync, GitBranch, Lightbulb, List, Network, PencilRuler, Search, Sparkles, Trash2, Upload, X } from "lucide-react";
import { colorsOf, rootOf, type MindMap, type MindNode, type Placement } from "../core/mindmap.ts";
import { addIdeas, descendants, hashTags, graphLayout, mergeNodes, moveNode, pathOf, reviewVault, STATUSES, updateNode, vaultFiles, vaultFromElements, vaultLinks, vaultOutline, type Suggestion } from "../core/vault.ts";
import { removeNode } from "../core/mindmap.ts";
import { chooseFolder, connectedFolder, createVault, disconnectFolder, findVault, folderReady, folderSupported, importInbox, importNoteFiles, saveVault, syncFolder, zip } from "../lib/vaultStore.ts";
import { localStore, onLocalChange } from "../lib/localStore.ts";
import { saveFile } from "../lib/platform.ts";
import { Button, IconButton, Segmented, toast, toastError } from "./ui.tsx";
import { SyncBadge } from "./Status.tsx";

type View = "graph" | "list";
interface State { docId: string; map: MindMap; }

export function Vault({ onBack, onOpenDoc }: { onBack: () => void; onOpenDoc: (id: string) => void }) {
  const [st, setSt] = useState<State | null | undefined>(undefined);
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => (matchMedia?.("(max-width: 700px)").matches ? "list" : "graph"));
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Meine Ideen");
  const [log, setLog] = useState<Placement[]>([]);
  const [q, setQ] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState<{ name: string; ready: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const stRef = useRef(st);
  stRef.current = st;
  const saving = useRef(false);

  // ---- laden (und Fernänderungen aus anderen Tabs/Geräten übernehmen)
  const load = useCallback(async () => {
    if (saving.current) return;
    const v = await findVault();
    if (!v) { setSt(null); return; }
    let map = v.map;
    const inbox = await importInbox(v.doc.id, map);
    if (inbox.count) {
      map = inbox.map;
      await saveVault(v.doc.id, map);
      toast(`${inbox.count} Idee${inbox.count === 1 ? "" : "n"} aus dem Eingang übernommen (${inbox.from.join(", ")})`, "ok");
    }
    setSt({ docId: v.doc.id, map });
  }, []);
  useEffect(() => { void load().catch((e) => { toastError(e); setSt(null); }); }, [load]);
  useEffect(() => onLocalChange(async (id) => {
    const cur = stRef.current;
    if (saving.current) return;
    if (!cur || id === cur.docId) {
      const d = cur ? await localStore.getDoc(cur.docId) : null;
      const m = d ? vaultFromElements(d.content.elements) : null;
      if (m && JSON.stringify(m.nodes) !== JSON.stringify(cur!.map.nodes)) setSt({ docId: cur!.docId, map: m });
      else if (!cur) void load();
    } else void load(); // z. B. neuer Ideen-Eingang
  }), [load]);

  // ---- PC-Ordner
  const refreshFolder = useCallback(async () => {
    const h = await connectedFolder();
    setFolder(h ? { name: h.name, ready: await folderReady(h) } : null);
  }, []);
  useEffect(() => { void refreshFolder(); }, [refreshFolder]);

  const commit = useCallback(async (map: MindMap, msg?: string) => {
    const cur = stRef.current;
    if (!cur) return;
    setSt({ ...cur, map });
    saving.current = true;
    try { await saveVault(cur.docId, map); } catch (e) { toastError(e, "Speichern: "); } finally { saving.current = false; }
    if (msg) toast(msg, "ok");
    // Ordner still mitschreiben, wenn erlaubt
    const h = await connectedFolder();
    if (h && (await folderReady(h))) await syncFolder(h, map).catch(() => undefined);
  }, []);

  const runFolderSync = async (ask: boolean) => {
    const cur = stRef.current;
    if (!cur) return;
    let h = await connectedFolder();
    try {
      if (!h) { h = await chooseFolder(); }
      if (!(await folderReady(h, ask))) { toast("Kein Schreibrecht für den Ordner. Bitte erneut auf „Ordner abgleichen“ tippen und erlauben.", "info"); return; }
      setBusy(true);
      const r = await syncFolder(h, cur.map);
      if (r.changed || r.added) await commit(r.map);
      toast(`Ordner „${h.name}“ abgeglichen: ${r.written} Datei${r.written === 1 ? "" : "en"} geschrieben, ${r.changed} geändert, ${r.added} neu aus Obsidian`, "ok");
      await refreshFolder();
    } catch (e) {
      if ((e as Error).name !== "AbortError") toastError(e, "Ordner: ");
    } finally { setBusy(false); }
  };
  // beim Zurückkehren in den Tab Ordner prüfen (Änderungen aus Obsidian)
  useEffect(() => {
    const on = () => { if (document.visibilityState === "visible" && folder?.ready) void runFolderSync(false); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  });

  // ---- Ideen
  const add = async () => {
    const cur = stRef.current;
    if (!cur || !text.trim()) return;
    const lines = text.split("\n").filter((l) => l.trim());
    const ideas = lines.some((l) => /^\s+/.test(l)) ? [{ text }] : lines.map((l) => ({ text: l }));
    const { map, placements } = addIdeas(cur.map, ideas);
    setText("");
    setLog((l) => [...placements.slice().reverse(), ...l].slice(0, 5));
    const fresh = placements.filter((p) => !p.skipped);
    if (!fresh.length) { toast("Schon im Vault vorhanden", "info"); return; }
    if (fresh.length === 1) setSel(fresh[0].nodeId);
    await commit(map);
  };

  const suggestions = useMemo(() => (st ? reviewVault(st.map).filter((s) => !dismissed.has(JSON.stringify(s))) : []), [st, dismissed]);
  const apply = async (s: Suggestion) => {
    if (!st) return;
    if (s.kind === "doppelt") await commit(mergeNodes(st.map, s.a, s.b), "Zusammengeführt");
    else if (s.kind === "verschieben") await commit(moveNode(st.map, s.id, s.to), "Verschoben");
    else { setSel(s.id); setDismissed((d) => new Set(d).add(JSON.stringify(s))); }
  };

  const copyForAi = async () => {
    if (!st) return;
    const prompt = `Das ist mein Ideen-Vault (Mindmap). Prüfe ihn bitte: Doppelte zusammenfassen, besser einordnen, fehlende Verknüpfungen und nächste Schritte vorschlagen. Antworte mit neuen Ideen als Liste im Format „Ast > Idee“, die ich unten im Vault einfügen kann.\n\n${vaultOutline(st.map)}`;
    try { await navigator.clipboard.writeText(prompt); toast("Text für Claude, ChatGPT oder Gemini kopiert – dort einfügen, Antwort hier unten einfügen.", "ok", undefined, 6000); }
    catch { await saveFile("ideen-vault-fuer-ki.md", prompt, "text/markdown"); }
  };

  const exportZip = async () => {
    if (!st) return;
    await saveFile(`ideen-vault-${new Date().toISOString().slice(0, 10)}.zip`, zip(vaultFiles(st.map).map((f) => ({ ...f, path: `Ideen-Vault/${f.path}` }))), "application/zip");
  };
  const importNotes = async () => {
    if (!st) return;
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true; input.accept = ".md,text/markdown";
    if (folderSupported() || "webkitdirectory" in input) input.setAttribute("webkitdirectory", "");
    input.onchange = async () => {
      const r = await importNoteFiles(st.map, [...(input.files ?? [])]);
      if (r.added || r.changed) await commit(r.map, `${r.added} neue, ${r.changed} geänderte Notizen übernommen`);
      else toast("Keine neuen oder geänderten Notizen gefunden", "info");
    };
    input.click();
  };

  // ---------------------------------------------------------------- Darstellung
  if (st === undefined) return <div className="ds-boot">Ideen-Vault wird geladen …</div>;

  const header = (
    <header className="ds-ov-top ds-vault-top">
      <a className="ds-back" href="#/" onClick={(e) => { e.preventDefault(); onBack(); }}><ArrowLeft size={16} /><span>Übersicht</span></a>
      <div className="ds-ov-brand"><Lightbulb size={22} className="ds-vault-logo" aria-hidden="true" /><div><h1>Ideen-Vault</h1><small>Mindmap · Notizen · Wissensgraph</small></div></div>
      <div className="ds-spacer" />
      <SyncBadge />
    </header>
  );

  if (st === null) {
    return (
      <div className="ds-vault">
        {header}
        <main className="ds-vault-empty">
          <h2>Dein Ideen-Vault</h2>
          <p>Hier sammelst du alle Ideen. Du tippst sie unten ein, Drawing Studio ordnet sie automatisch an den passenden Ast, verknüpft ähnliche Ideen und schlägt dir Aufräumen vor. Alles liegt auf deinem Gerät und – wenn du angemeldet bist – auch in Nexus. Auf Wunsch als Obsidian-Ordner auf deinem PC, und Claude, ChatGPT oder Gemini können Ideen hinzufügen.</p>
          <label className="ds-vault-field">Name der Mitte
            <input className="ds-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void createVault(title).then((v) => setSt({ docId: v.doc.id, map: v.map })); }} />
          </label>
          <Button variant="primary" onClick={() => void createVault(title).then((v) => setSt({ docId: v.doc.id, map: v.map })).catch(toastError)}>Vault anlegen</Button>
        </main>
      </div>
    );
  }

  const map = st.map;
  const selNode = sel ? map.nodes.find((n) => n.id === sel) ?? null : null;
  const ideas = map.nodes.filter((n) => n.parent !== null);

  return (
    <div className="ds-vault">
      {header}
      <div className="ds-vault-tools">
        <Segmented label="Ansicht" value={view} onChange={setView} options={[{ value: "graph", label: "Graph", icon: <Network size={14} /> }, { value: "list", label: "Liste", icon: <List size={14} /> }]} />
        <label className="ds-search ds-vault-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" placeholder="Ideen durchsuchen" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ideen durchsuchen" />
        </label>
        <span className="ds-vault-count">{ideas.length} Ideen</span>
        <div className="ds-spacer" />
        {folderSupported() ? (
          <Button onClick={() => void runFolderSync(true)} disabled={busy} title={folder ? `Mit Ordner „${folder.name}“ abgleichen (Obsidian)` : "Ordner auf dem PC wählen, z. B. deinen Obsidian-Vault"}>
            <FolderSync size={15} /><span className="ds-vault-lbl">{folder ? `Ordner „${folder.name}“ abgleichen` : "PC-Ordner verbinden"}</span>
          </Button>
        ) : null}
        {folder ? <IconButton label="Ordner trennen" onClick={() => void disconnectFolder().then(refreshFolder)}><X size={15} /></IconButton> : null}
        <Button onClick={exportZip} title="Alle Ideen als Obsidian-Ordner (Markdown + graph.json) herunterladen"><Download size={15} /><span className="ds-vault-lbl">Obsidian-Export</span></Button>
        <Button onClick={importNotes} title="Markdown-Notizen (z. B. aus Obsidian) übernehmen"><Upload size={15} /><span className="ds-vault-lbl">Import</span></Button>
        <Button onClick={copyForAi} title="Vault als Text für Claude, ChatGPT oder Gemini kopieren"><Bot size={15} /><span className="ds-vault-lbl">KI fragen</span></Button>
        <Button onClick={() => onOpenDoc(st.docId)} title="Als Zeichnung im Editor öffnen"><PencilRuler size={15} /><span className="ds-vault-lbl">Als Mindmap</span></Button>
      </div>

      <div className="ds-vault-body">
        <section className="ds-vault-main" aria-label={view === "graph" ? "Wissensgraph" : "Ideenliste"}>
          {view === "graph" ? <Graph map={map} sel={sel} q={q} onSelect={setSel} /> : <Tree map={map} sel={sel} q={q} onSelect={setSel} />}
        </section>
        <aside className="ds-vault-side">
          {selNode ? <Detail key={selNode.id} map={map} node={selNode} onChange={commit} onClose={() => setSel(null)} onSelect={setSel} /> : null}
          <Suggestions items={suggestions} map={map} onApply={apply} onDismiss={(s) => setDismissed((d) => new Set(d).add(JSON.stringify(s)))} onSelect={setSel} />
        </aside>
      </div>

      <footer className="ds-vault-input">
        {log.length ? (
          <ul className="ds-mm-log" aria-label="Zuletzt eingeordnet">
            {log.map((p, i) => <li key={i} className={p.skipped ? "is-skip" : ""}><b>{p.label}</b> → {p.parentLabel} <small>{p.reason}</small></li>)}
          </ul>
        ) : null}
        <div className="ds-mm-row">
          <Sparkles size={18} className="ds-vault-spark" aria-hidden="true" />
          <textarea className="ds-input ds-mm-text" rows={text.includes("\n") ? Math.min(6, text.split("\n").length) : 1} aria-label="Idee eingeben"
            placeholder="Idee eintippen und Enter – wird automatisch einsortiert. Gezielt: „Ast > Idee“, #Schlagwort"
            value={text} maxLength={8000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void add(); } }} />
          <button type="button" className="ds-btn ds-btn-primary" onClick={() => void add()} aria-label="Idee hinzufügen"><CornerDownLeft size={16} />Hinzufügen</button>
        </div>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------- Graph

function Graph({ map, sel, q, onSelect }: { map: MindMap; sel: string | null; q: string; onSelect: (id: string) => void }) {
  const W = 1200, H = 800;
  const links = useMemo(() => vaultLinks(map), [map]);
  const pos = useMemo(() => graphLayout(map, links, { width: W, height: H }, map.nodes.length > 300 ? 80 : 220), [map, links]);
  const colors = useMemo(() => colorsOf(map), [map]);
  // Ausschnitt so wählen, dass alle Knoten (mit Beschriftung) ins Bild passen; neu bei mehr/weniger Knoten
  const fit = useMemo(() => {
    const ps = [...pos.values()];
    if (!ps.length) return { x: 0, y: 0, w: W, h: H };
    const x0 = Math.min(...ps.map((p) => p.x)) - 120, x1 = Math.max(...ps.map((p) => p.x)) + 120;
    const y0 = Math.min(...ps.map((p) => p.y)) - 50, y1 = Math.max(...ps.map((p) => p.y)) + 60;
    let w = Math.max(360, x1 - x0), h = Math.max(260, y1 - y0);
    const ratio = W / H; // Seitenverhältnis halten
    if (w / h > ratio) h = w / ratio; else w = h * ratio;
    return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
  }, [pos]);
  const [vb, setVb] = useState(fit);
  useEffect(() => { setVb(fit); }, [map.nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ x: number; y: number; vb: typeof vb } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (n: MindNode) => !words.length || words.every((w) => `${n.label} ${n.note ?? ""} ${(n.tags ?? []).join(" ")}`.toLowerCase().includes(w));
  const kids = (id: string) => map.nodes.filter((k) => k.parent === id).length;
  const root = rootOf(map);
  const near = sel ? new Set([sel, ...links.filter((l) => l.from === sel || l.to === sel).flatMap((l) => [l.from, l.to])]) : null;

  const onWheel = (e: React.WheelEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const f = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const mx = vb.x + ((e.clientX - r.left) / r.width) * vb.w, my = vb.y + ((e.clientY - r.top) / r.height) * vb.h;
    const w = Math.min(W * 4, Math.max(200, vb.w * f)), h = (w / vb.w) * vb.h;
    setVb({ x: mx - ((mx - vb.x) * w) / vb.w, y: my - ((my - vb.y) * h) / vb.h, w, h });
  };
  return (
    <svg ref={svg} className="ds-vault-graph" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" onDoubleClick={() => setVb(fit)} role="img" aria-label="Wissensgraph der Ideen"
      onWheel={onWheel}
      onPointerDown={(e) => { if ((e.target as Element).tagName === "svg") { drag.current = { x: e.clientX, y: e.clientY, vb }; (e.currentTarget as Element).setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; const r = svg.current!.getBoundingClientRect(); setVb({ ...d.vb, x: d.vb.x - ((e.clientX - d.x) / r.width) * d.vb.w, y: d.vb.y - ((e.clientY - d.y) / r.height) * d.vb.h }); }}
      onPointerUp={() => { drag.current = null; }}>
      {links.map((l, i) => {
        const a = pos.get(l.from), b = pos.get(l.to);
        if (!a || !b) return null;
        const dim = near && !(near.has(l.from) && near.has(l.to));
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`ds-vg-edge is-${l.kind}${dim ? " is-dim" : ""}`} stroke={l.kind === "ast" ? colors.get(l.to)?.[0] : undefined} />;
      })}
      {map.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const r = n.id === root.id ? 22 : 7 + Math.min(10, kids(n.id) * 1.6);
        const [stroke, fill] = colors.get(n.id) ?? ["#888", "#ccc"];
        const dim = (near && !near.has(n.id)) || !hit(n);
        return (
          <g key={n.id} className={`ds-vg-node${n.id === sel ? " is-sel" : ""}${dim ? " is-dim" : ""}${n.status === "erledigt" ? " is-done" : ""}`} transform={`translate(${p.x} ${p.y})`}
            onClick={() => onSelect(n.id)} role="button" tabIndex={0} aria-label={n.label} onKeyDown={(e) => { if (e.key === "Enter") onSelect(n.id); }}>
            <circle r={r} fill={fill} stroke={stroke} strokeWidth={n.id === sel ? 4 : 2} />
            <text y={r + 14} textAnchor="middle">{n.label.length > 34 ? `${n.label.slice(0, 32)}…` : n.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- Liste

function Tree({ map, sel, q, onSelect }: { map: MindMap; sel: string | null; q: string; onSelect: (id: string) => void }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = (n: MindNode) => `${n.label} ${n.note ?? ""} ${(n.tags ?? []).join(" ")}`.toLowerCase();
  const matches = new Set(map.nodes.filter((n) => words.length && words.every((w) => hay(n).includes(w))).flatMap((n) => pathOf(map, n.id).map((x) => x.id)));
  const colors = colorsOf(map);
  const render = (id: string, depth: number): React.ReactNode => map.nodes.filter((k) => k.parent === id && (!words.length || matches.has(k.id))).map((k) => (
    <li key={k.id}>
      <button type="button" className={`ds-vt-item${k.id === sel ? " is-sel" : ""}${k.status === "erledigt" ? " is-done" : ""}`} onClick={() => onSelect(k.id)} style={{ paddingLeft: 10 + depth * 18 }}>
        <span className="ds-vt-dot" style={{ background: colors.get(k.id)?.[0] }} />
        <span className="ds-vt-label">{k.label}</span>
        {k.status && k.status !== "neu" ? <span className="ds-vt-status">{k.status}</span> : null}
        {k.note ? <span className="ds-vt-note" title={k.note}>Notiz</span> : null}
        {(k.tags ?? []).slice(0, 3).map((t) => <span key={t} className="ds-tag">#{t}</span>)}
      </button>
      <ul>{render(k.id, depth + 1)}</ul>
    </li>
  ));
  const root = rootOf(map);
  return (
    <div className="ds-vault-tree">
      <button type="button" className={`ds-vt-root${root.id === sel ? " is-sel" : ""}`} onClick={() => onSelect(root.id)}>{root.label}</button>
      <ul>{render(root.id, 0)}</ul>
    </div>
  );
}

// ---------------------------------------------------------------- Details einer Idee

function Detail({ map, node, onChange, onClose, onSelect }: { map: MindMap; node: MindNode; onChange: (m: MindMap, msg?: string) => Promise<void>; onClose: () => void; onSelect: (id: string) => void }) {
  const [label, setLabel] = useState(node.label);
  const [note, setNote] = useState(node.note ?? "");
  const [tags, setTags] = useState((node.tags ?? []).join(", "));
  const isRoot = node.parent === null;
  const blocked = descendants(map, node.id);
  const save = (patch: Partial<MindNode>) => void onChange(updateNode(map, node.id, patch));
  const related = vaultLinks(map).filter((l) => l.kind === "verwandt" && (l.from === node.id || l.to === node.id)).map((l) => (l.from === node.id ? l.to : l.from));
  const name = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  return (
    <section className="ds-vault-detail" aria-label="Idee bearbeiten">
      <header>
        <small>{pathOf(map, node.id).slice(0, -1).map((n) => n.label).join(" › ") || "Mitte"}</small>
        <IconButton label="Schließen" onClick={onClose}><X size={15} /></IconButton>
      </header>
      <input className="ds-input ds-vd-title" aria-label="Titel" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} onBlur={() => { if (label.trim() && label.trim() !== node.label) save({ label: label.trim() }); }} />
      <textarea className="ds-input ds-vd-note" aria-label="Notiz" placeholder="Notiz (Markdown). [[Andere Idee]] verknüpft, #Schlagwort ordnet zu." rows={6} value={note} maxLength={20000}
        onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note !== (node.note ?? "")) { const t = [...new Set([...(node.tags ?? []), ...hashTags(note).map((x) => x.toLowerCase())])]; setTags(t.join(", ")); save({ note: note.trim() || undefined, tags: t.length ? t : undefined }); } }} />
      {!isRoot ? (
        <div className="ds-vd-grid">
          <label>Status
            <select className="ds-input" value={node.status ?? "neu"} onChange={(e) => save({ status: e.target.value as MindNode["status"] })}>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Gehört zu
            <select className="ds-input" value={node.parent ?? ""} onChange={(e) => void onChange(moveNode(map, node.id, e.target.value), "Verschoben")}>
              {map.nodes.filter((n) => n.id !== node.id && !blocked.has(n.id)).map((n) => <option key={n.id} value={n.id}>{pathOf(map, n.id).map((x) => x.label).join(" › ")}</option>)}
            </select>
          </label>
          <label className="is-wide">Schlagwörter
            <input className="ds-input" value={tags} placeholder="z. B. nexus, geld" onChange={(e) => setTags(e.target.value)}
              onBlur={() => { const t = [...new Set(tags.split(/[,\s]+/).map((x) => x.replace(/^#/, "").trim().toLowerCase()).filter(Boolean))]; if (t.join(",") !== (node.tags ?? []).join(",")) save({ tags: t.length ? t : undefined }); }} />
          </label>
        </div>
      ) : null}
      {related.length ? (
        <div className="ds-vd-related"><GitBranch size={14} aria-hidden="true" /> Verwandt: {related.slice(0, 8).map((id) => <button key={id} type="button" className="ds-link" onClick={() => onSelect(id)}>{name(id)}</button>)}</div>
      ) : null}
      {node.created ? <small className="ds-vd-meta">Angelegt {new Date(node.created).toLocaleDateString("de-DE")}{node.source ? ` · von ${node.source}` : ""}</small> : null}
      {!isRoot ? (
        <Button variant="danger" onClick={() => { if (confirm(`„${node.label}“${map.nodes.some((n) => n.parent === node.id) ? " mit allen Unterpunkten" : ""} löschen?`)) { void onChange(removeNode(map, node.id), "Gelöscht"); onClose(); } }}>
          <Trash2 size={15} />Löschen
        </Button>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- Vorschläge

function Suggestions({ items, map, onApply, onDismiss, onSelect }: { items: Suggestion[]; map: MindMap; onApply: (s: Suggestion) => void; onDismiss: (s: Suggestion) => void; onSelect: (id: string) => void }) {
  if (!items.length) return <p className="ds-vault-ok"><Sparkles size={14} aria-hidden="true" /> Alles aufgeräumt. Neue Vorschläge erscheinen, sobald du Ideen hinzufügst.</p>;
  const action = (s: Suggestion) => (s.kind === "doppelt" ? "Zusammenführen" : s.kind === "verschieben" ? "Verschieben" : "Ansehen");
  const focus = (s: Suggestion) => ("id" in s ? s.id : s.a);
  void map;
  return (
    <section className="ds-vault-sugg" aria-label="Vorschläge zum Aufräumen">
      <h3><Sparkles size={14} aria-hidden="true" /> Vorschläge ({items.length})</h3>
      <ul>
        {items.map((s, i) => (
          <li key={i}>
            <button type="button" className="ds-link" onClick={() => onSelect(focus(s))}>{s.text}</button>
            <div className="ds-row">
              <Button variant="primary" onClick={() => onApply(s)}>{action(s)}</Button>
              <Button variant="ghost" onClick={() => onDismiss(s)}>Ignorieren</Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
