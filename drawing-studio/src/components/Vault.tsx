// Ideen-Vault: Notizbuch wie Obsidian, aber direkt in Drawing Studio (kein Ordner, keine Extra-App).
// Notizen in Markdown mit Vorschau, [[Wikilinks]] mit Vorschlägen und Rückverweisen, Schlagwörter,
// Sammlungen, Graph, Schnellsuche (Strg+K), Tagesnotiz, Vorlagen, Anheften, Verlauf.
// Gespeichert als Zeichnung „Ideen-Vault“ (Gerät + Nexus/Supabase → auf allen Geräten gleich).
// Automatisch eingetragen: Eingang von KIs, Mindmaps, Nexus-Projekte, Übergaben, Links „#/vault?add=…“.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Bot, CalendarDays, CornerDownLeft, Download, Eye, FilePlus2, FolderSync, GitBranch, History, Lightbulb, Link2, List, MoreHorizontal, Network, PencilLine, PencilRuler, Pin, PinOff, Search, Sparkles, Trash2, Upload, X, FileCode2, BarChart3 } from "lucide-react";
import { colorsOf, removeNode, rootOf, type MindMap, type MindNode, type Placement } from "../core/mindmap.ts";
import {
  addIdeaLink, addIdeas, allTags, backlinks, collections, dailyNote, descendants, editNode, graphLayout, hashTags, mergeNodes, moveNode, newNote,
  NOTE_TEMPLATES, parseAddLink, pathOf, recent, reviewVault, searchVault, STATUSES, vaultFiles, vaultFromElements, vaultLinks, vaultOutline, type Suggestion,
} from "../core/vault.ts";
import { normalize } from "../core/mindmap.ts";
import { renderMarkdown, wikilinkQuery } from "../core/markdown.ts";
import { addFiles, buildGraph, communities, communityNames, explain, godNodes, graphifyJson, graphReport, isCode, isText, query, surprising, suggestedQuestions, wikiFiles, type Answer } from "../core/graphify.ts";
import { chooseFolder, connectedFolder, createVault, disconnectFolder, findVault, folderReady, folderSupported, importAutoSources, importInbox, importNoteFiles, saveVault, syncFolder, zip } from "../lib/vaultStore.ts";
import { localStore, onLocalChange } from "../lib/localStore.ts";
import { saveFile } from "../lib/platform.ts";
import { CONFIG } from "../config.ts";
import { Button, IconButton, Menu, Modal, Segmented, Switch, toast, toastError } from "./ui.tsx";
import { SyncBadge } from "./Status.tsx";

type View = "graph" | "list" | "report";
interface State { docId: string; map: MindMap; }
const AUTO_KEY = "vault-auto";

export function Vault({ onBack, onOpenDoc }: { onBack: () => void; onOpenDoc: (id: string) => void }) {
  const [st, setSt] = useState<State | null | undefined>(undefined);
  const [sel, setSel] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => (typeof matchMedia !== "undefined" && matchMedia("(max-width: 700px)").matches ? "list" : "graph"));
  const [text, setText] = useState("");
  const [title, setTitle] = useState("Meine Ideen");
  const [log, setLog] = useState<Placement[]>([]);
  const [q, setQ] = useState("");
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [folder, setFolder] = useState<{ name: string; ready: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [quick, setQuick] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [auto, setAuto] = useState(true);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const stRef = useRef(st);
  stRef.current = st;
  const saving = useRef(false);

  // ---- laden: Vault, Eingang von KIs, Link „#/vault?add=…“, automatische Quellen
  const load = useCallback(async () => {
    if (saving.current) return;
    const v = await findVault();
    if (!v) { setSt(null); return; }
    let map = v.map;
    const notes: string[] = [];
    const inbox = await importInbox(v.doc.id, map);
    if (inbox.count) { map = inbox.map; notes.push(`${inbox.count} aus dem Eingang (${inbox.from.join(", ")})`); }
    const link = parseAddLink(location.hash);
    if (link) {
      const r = addIdeas(map, [link]);
      map = r.map;
      if (r.placements.some((p) => !p.skipped)) notes.push(`„${link.text}“ über Link`);
      history.replaceState(null, "", "#/vault");
    }
    const autoOn = await localStore.get<boolean>(AUTO_KEY, true);
    setAuto(autoOn);
    if (autoOn) {
      const r = await importAutoSources(v.doc.id, map).catch(() => null);
      if (r && (r.added || r.updated)) { map = r.map; notes.push(`${r.added} neu${r.updated ? `, ${r.updated} aktualisiert` : ""} aus Mindmaps, Projekten und Übergaben`); }
    }
    if (map !== v.map) await saveVault(v.doc.id, map);
    if (notes.length) toast(`Eingetragen: ${notes.join(" · ")}`, "ok", undefined, 6000);
    setSt({ docId: v.doc.id, map });
  }, []);
  useEffect(() => { void load().catch((e) => { toastError(e); setSt(null); }); }, [load]);
  // Link „#/vault?add=…“ auch bei schon offenem Vault übernehmen
  useEffect(() => {
    const onHash = () => { if (parseAddLink(location.hash)) void load().catch(toastError); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [load]);
  useEffect(() => onLocalChange(async (id) => {
    const cur = stRef.current;
    if (saving.current) return;
    if (!cur || id === cur.docId) {
      const d = cur ? await localStore.getDoc(cur.docId) : null;
      const m = d ? vaultFromElements(d.content.elements) : null;
      if (m && JSON.stringify(m.nodes) !== JSON.stringify(cur!.map.nodes)) setSt({ docId: cur!.docId, map: m });
      else if (!cur) void load();
    } else void load(); // z. B. neuer Ideen-Eingang vom Abgleich
  }), [load]);

  // ---- Strg+K: Schnellsuche
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQuick(true); }
      if ((e.ctrlKey || e.metaKey) && e.altKey && e.key.toLowerCase() === "d") { e.preventDefault(); void openDaily(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const refreshFolder = useCallback(async () => {
    const h = await connectedFolder();
    setFolder(h ? { name: h.name, ready: await folderReady(h) } : null);
  }, []);
  useEffect(() => { void refreshFolder(); }, [refreshFolder]);

  /** Speichert den Vault. Mit einer Funktion wird immer auf den neuesten Stand aufgesetzt (verzögerte Speicherungen überschreiben nichts). */
  const commit = useCallback(async (next: MindMap | ((latest: MindMap) => MindMap), msg?: string) => {
    const cur = stRef.current;
    if (!cur) return;
    const map = typeof next === "function" ? next(cur.map) : next;
    if (map === cur.map) return;
    stRef.current = { ...cur, map };
    setSt(stRef.current);
    saving.current = true;
    try { await saveVault(cur.docId, map); } catch (e) { toastError(e, "Speichern: "); } finally { saving.current = false; }
    if (msg) toast(msg, "ok");
    const h = await connectedFolder();
    if (h && (await folderReady(h))) await syncFolder(h, map).catch(() => undefined);
  }, []);

  const runFolderSync = async () => {
    const cur = stRef.current;
    if (!cur) return;
    let h = await connectedFolder();
    try {
      if (!h) h = await chooseFolder();
      if (!(await folderReady(h, true))) { toast("Kein Schreibrecht für den Ordner.", "info"); return; }
      setBusy(true);
      const r = await syncFolder(h, cur.map);
      if (r.changed || r.added) await commit(r.map);
      toast(`Ordner „${h.name}“ abgeglichen: ${r.written} Dateien geschrieben, ${r.changed} geändert, ${r.added} neu`, "ok");
      await refreshFolder();
    } catch (e) { if ((e as Error).name !== "AbortError") toastError(e, "Ordner: "); } finally { setBusy(false); }
  };

  // ---- Ideen und Notizen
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
  const openDaily = async () => {
    const cur = stRef.current;
    if (!cur) return;
    const r = dailyNote(cur.map);
    if (r.map !== cur.map) await commit(r.map);
    setSel(r.id);
  };
  const createNote = async (t: string, template: string, parent?: string) => {
    const cur = stRef.current;
    if (!cur) return;
    const r = newNote(cur.map, t, { template, parent });
    if (r.map !== cur.map) await commit(r.map);
    setSel(r.id);
  };
  const openTitle = async (t: string) => {
    const cur = stRef.current;
    if (!cur) return;
    const hit = cur.map.nodes.find((n) => normalize(n.label) === normalize(t));
    if (hit) setSel(hit.id); else await createNote(t, "leer");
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
    const prompt = `Das ist mein Ideen-Vault. Prüfe ihn: Doppeltes zusammenfassen, besser einordnen, fehlende Verknüpfungen und nächste Schritte vorschlagen. Antworte mit neuen Ideen als Liste „Ast > Idee“, die ich im Vault einfügen kann.\n\n${vaultOutline(st.map)}`;
    try { await navigator.clipboard.writeText(prompt); toast("Text für Claude, ChatGPT oder Gemini kopiert.", "ok"); }
    catch { await saveFile("ideen-vault-fuer-ki.md", prompt, "text/markdown"); }
  };
  const copyAddLink = async () => {
    const url = addIdeaLink(CONFIG.webUrl, { text: "Meine neue Idee", from: "link" });
    try { await navigator.clipboard.writeText(url); toast("Link kopiert. Text nach „add=“ ersetzen – wer ihn öffnet, legt die Idee in deinen Vault.", "ok", undefined, 7000); }
    catch { toast(url, "info", undefined, 10000); }
  };
  const exportZip = async () => {
    if (!st) return;
    const files = [...vaultFiles(st.map).filter((f) => f.path !== "graph.json"), { path: "graph.json", content: JSON.stringify(graphifyJson(st.map), null, 1) }, { path: "GRAPH_REPORT.md", content: graphReport(st.map) }, ...wikiFiles(st.map)];
    await saveFile(`ideen-vault-${new Date().toISOString().slice(0, 10)}.zip`, zip(files.map((f) => ({ ...f, path: `Ideen-Vault/${f.path}` }))), "application/zip");
  };
  const importNotes = () => {
    if (!st) return;
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true; input.accept = ".md,text/markdown";
    input.onchange = async () => {
      const r = await importNoteFiles(st.map, [...(input.files ?? [])]);
      if (r.added || r.changed) await commit(r.map, `${r.added} neue, ${r.changed} geänderte Notizen übernommen`);
      else toast("Keine neuen oder geänderten Notizen gefunden", "info");
    };
    input.click();
  };
  const importFiles = (dir: boolean) => {
    if (!st) return;
    const input = document.createElement("input");
    input.type = "file"; input.multiple = true;
    if (dir) input.setAttribute("webkitdirectory", "");
    input.onchange = async () => {
      const all = [...(input.files ?? [])].filter((f) => (isCode(f.name) || isText(f.name)) && f.size < 1024 * 1024 && !/(^|\/)(node_modules|\.git|dist|build)\//.test((f as File & { webkitRelativePath?: string }).webkitRelativePath ?? "")).slice(0, 400);
      const files = await Promise.all(all.map(async (f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, text: await f.text() })));
      const cur = stRef.current;
      if (!cur) return;
      const r = addFiles(cur.map, files);
      if (r.added) await commit(r.map, `${r.added} Dateien/Bausteine eingelesen und verknüpft`); else toast("Keine neuen Text- oder Code-Dateien gefunden", "info");
    };
    input.click();
  };
  const toggleAuto = async (v: boolean) => { setAuto(v); await localStore.set(AUTO_KEY, v); if (v) void load(); };

  // ---------------------------------------------------------------- Darstellung
  if (st === undefined) return <div className="ds-boot">Ideen-Vault wird geladen …</div>;

  const header = (
    <header className="ds-ov-top ds-vault-top">
      <a className="ds-back" href="#/" onClick={(e) => { e.preventDefault(); onBack(); }}><ArrowLeft size={16} /><span>Übersicht</span></a>
      <div className="ds-ov-brand"><Lightbulb size={22} className="ds-vault-logo" aria-hidden="true" /><div><h1>Ideen-Vault</h1><small>Notizen · Mindmap · Wissensgraph</small></div></div>
      <div className="ds-spacer" />
      {st ? <button type="button" className="ds-vault-quickbtn" onClick={() => setQuick(true)} aria-label="Schnellsuche (Strg+K)"><Search size={15} /><span>Suchen</span><kbd>Strg K</kbd></button> : null}
      <SyncBadge />
    </header>
  );

  if (st === null) {
    const make = () => void createVault(title).then((v) => setSt({ docId: v.doc.id, map: v.map })).then(() => load()).catch(toastError);
    return (
      <div className="ds-vault">
        {header}
        <main className="ds-vault-empty">
          <h2>Dein Ideen-Vault</h2>
          <p>Ein Notizbuch für alle Ideen – wie Obsidian, nur ohne Einrichten. Unten tippen, alles wird automatisch einsortiert, verknüpft und auf all deinen Geräten gespeichert. Ideen aus KI-Chats, Mindmaps, Nexus-Projekten und Übergaben landen von selbst hier.</p>
          <label className="ds-vault-field">Name der Mitte
            <input className="ds-input" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") make(); }} />
          </label>
          <Button variant="primary" onClick={make}>Vault anlegen</Button>
        </main>
      </div>
    );
  }

  const map = st.map;
  const selNode = sel ? map.nodes.find((n) => n.id === sel) ?? null : null;
  const ideas = map.nodes.filter((n) => n.parent !== null);
  const pinned = map.nodes.filter((n) => n.pinned);

  return (
    <div className="ds-vault">
      {header}
      <div className={`ds-vault-body${selNode ? " has-note" : ""}`}>
        <nav className="ds-vault-nav" aria-label="Vault-Navigation">
          <div className="ds-vn-actions">
            <Button variant="primary" onClick={() => setNewOpen(true)}><FilePlus2 size={15} />Neue Notiz</Button>
            <Button onClick={() => void openDaily()} title="Tagesnotiz von heute (Strg+Alt+D)"><CalendarDays size={15} />Heute</Button>
          </div>
          {pinned.length ? <NavList title="Angeheftet" icon={<Pin size={13} />} items={pinned.map((n) => ({ id: n.id, label: n.label }))} sel={sel} onSelect={setSel} /> : null}
          <NavList title="Sammlungen" items={collections(map).map((c) => ({ id: c.node.id, label: c.node.label, count: c.count }))} sel={sel} onSelect={setSel} />
          {allTags(map).length ? (
            <section className="ds-vn-sec">
              <h3>Schlagwörter</h3>
              <div className="ds-vn-tags">{allTags(map).slice(0, 30).map((t) => <button key={t.tag} type="button" className={`ds-tag${q === `#${t.tag}` ? " is-on" : ""}`} onClick={() => setQ(q === `#${t.tag}` ? "" : `#${t.tag}`)}>#{t.tag} <small>{t.count}</small></button>)}</div>
            </section>
          ) : null}
          <NavList title="Verlauf" icon={<History size={13} />} items={recent(map, 8).map((n) => ({ id: n.id, label: n.label }))} sel={sel} onSelect={setSel} />
          <Suggestions items={suggestions} onApply={apply} onDismiss={(s) => setDismissed((d) => new Set(d).add(JSON.stringify(s)))} onSelect={setSel} />
        </nav>

        <section className="ds-vault-main" aria-label={view === "graph" ? "Wissensgraph" : "Ideenliste"}>
          <div className="ds-vault-tools">
            <Segmented label="Ansicht" value={view} onChange={setView} options={[{ value: "graph", label: "Graph", icon: <Network size={14} /> }, { value: "list", label: "Liste", icon: <List size={14} /> }, { value: "report", label: "Bericht", icon: <BarChart3 size={14} /> }]} />
            <label className="ds-search ds-vault-search">
              <Search size={15} aria-hidden="true" />
              <input type="search" placeholder="Filtern (Wörter oder #schlagwort)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ideen filtern" />
            </label>
            <span className="ds-vault-count">{ideas.length} Notizen</span>
            <div className="ds-spacer" />
            <Button onClick={() => importFiles(false)} title="Text-, Markdown- und Code-Dateien einlesen: werden Notizen und mit Importen verknüpft"><FileCode2 size={15} /><span className="ds-vault-lbl">Dateien & Code</span></Button>
            <Menu trigger={(t) => <IconButton label="Mehr" onClick={t}><MoreHorizontal size={16} /></IconButton>} items={[
              { label: "Ganzen Ordner einlesen (Code/Notizen)", icon: <FileCode2 size={15} />, onSelect: () => importFiles(true) },
              { label: "Als Mindmap bearbeiten", icon: <PencilRuler size={15} />, onSelect: () => onOpenDoc(st.docId) },
              { label: "KI fragen (Text kopieren)", icon: <Bot size={15} />, onSelect: () => void copyForAi() },
              { label: "Link zum Hinzufügen kopieren", icon: <Link2 size={15} />, onSelect: () => void copyAddLink() },
              "sep",
              { label: "Export (Markdown-ZIP, optional für Obsidian)", icon: <Download size={15} />, onSelect: () => void exportZip() },
              { label: "Markdown-Dateien importieren", icon: <Upload size={15} />, onSelect: importNotes },
              ...(folderSupported() ? [{ label: folder ? `Ordner „${folder.name}“ abgleichen` : "PC-Ordner abgleichen (optional)", icon: <FolderSync size={15} />, disabled: busy, onSelect: () => void runFolderSync() }] : []),
              ...(folder ? [{ label: "Ordner trennen", icon: <X size={15} />, onSelect: () => void disconnectFolder().then(refreshFolder) }] : []),
            ]} />
          </div>
          {view === "graph" ? <Graph map={map} sel={sel} q={q} onSelect={setSel} highlight={answer?.nodes} />
            : view === "list" ? <Tree map={map} sel={sel} q={q} onSelect={setSel} />
            : <Report map={map} answer={answer} onAnswer={setAnswer} onSelect={(id) => { setSel(id); }} onShowGraph={() => setView("graph")} />}
        </section>

        {selNode ? <NoteView key={selNode.id} map={map} node={selNode} onChange={commit} onClose={() => setSel(null)} onSelect={setSel} onOpenTitle={(t) => void openTitle(t)} onTag={(t) => setQ(`#${t}`)} /> : null}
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
            placeholder="Idee tippen, Enter – wird einsortiert („Ast > Idee“, #Schlagwort)"
            value={text} maxLength={8000} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void add(); } }} />
          <button type="button" className="ds-btn ds-btn-primary" onClick={() => void add()} aria-label="Idee hinzufügen"><CornerDownLeft size={16} /><span className="ds-vault-lbl">Hinzufügen</span></button>
        </div>
        <div className="ds-vault-auto"><Switch checked={auto} onChange={(v) => void toggleAuto(v)} label="Automatisch eintragen (Mindmaps, Nexus-Projekte, Übergaben, KI-Eingang)" /></div>
      </footer>

      {quick ? <QuickSwitcher map={map} onClose={() => setQuick(false)} onOpen={(id) => { setSel(id); setQuick(false); }} onCreate={(t) => { setQuick(false); void createNote(t, "leer"); }} /> : null}
      {newOpen ? <NewNoteDialog map={map} defaultParent={selNode?.id} onClose={() => setNewOpen(false)} onCreate={(t, tpl, p) => { setNewOpen(false); void createNote(t, tpl, p); }} /> : null}
    </div>
  );
}

// ---------------------------------------------------------------- Seitenleiste

function NavList({ title, icon, items, sel, onSelect }: { title: string; icon?: React.ReactNode; items: { id: string; label: string; count?: number }[]; sel: string | null; onSelect: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <section className="ds-vn-sec">
      <h3>{icon}{title}</h3>
      <ul>{items.map((it) => <li key={it.id}><button type="button" className={`ds-vn-item${it.id === sel ? " is-sel" : ""}`} onClick={() => onSelect(it.id)}><span>{it.label}</span>{it.count !== undefined ? <small>{it.count}</small> : null}</button></li>)}</ul>
    </section>
  );
}

// ---------------------------------------------------------------- Graph

const GROUP_COLORS = ["#e2a65b", "#7c6cf2", "#3fb27f", "#4c9be8", "#e5534b", "#22b8cf", "#d6589a", "#94c11f", "#f08c2e", "#5c7cfa", "#adb5bd"];

function Graph({ map, sel, q, onSelect, highlight }: { map: MindMap; sel: string | null; q: string; onSelect: (id: string) => void; highlight?: string[] }) {
  const W = 1200, H = 800;
  const links = useMemo(() => vaultLinks(map), [map]);
  const [colorBy, setColorBy] = useState<"ast" | "gruppe">("gruppe");
  const [only, setOnly] = useState<number | null>(null);
  const g = useMemo(() => buildGraph(map), [map]);
  const comm = useMemo(() => communities(g), [g]);
  const names = useMemo(() => communityNames(g, comm), [g, comm]);
  const hl = highlight?.length ? new Set(highlight) : null;
  const pos = useMemo(() => graphLayout(map, links, { width: W, height: H }, map.nodes.length > 300 ? 80 : 220), [map, links]);
  const colors = useMemo(() => colorsOf(map), [map]);
  const fit = useMemo(() => {
    const ps = [...pos.values()];
    if (!ps.length) return { x: 0, y: 0, w: W, h: H };
    const x0 = Math.min(...ps.map((p) => p.x)) - 120, x1 = Math.max(...ps.map((p) => p.x)) + 120;
    const y0 = Math.min(...ps.map((p) => p.y)) - 50, y1 = Math.max(...ps.map((p) => p.y)) + 60;
    let w = Math.max(360, x1 - x0), h = Math.max(260, y1 - y0);
    if (w / h > W / H) h = w / (W / H); else w = h * (W / H);
    return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h };
  }, [pos]);
  const [vb, setVb] = useState(fit);
  useEffect(() => { setVb(fit); }, [map.nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useRef<{ x: number; y: number; vb: typeof vb } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const hits = useMemo(() => (q.trim() ? new Set(searchVault(map, q, 1000).map((n) => n.id)) : null), [map, q]);
  const kids = (id: string) => map.nodes.filter((k) => k.parent === id).length;
  const root = rootOf(map);
  const near = hl ?? (sel ? new Set([sel, ...links.filter((l) => l.from === sel || l.to === sel).flatMap((l) => [l.from, l.to])]) : null);
  const groupColor = (id: string) => { const c = comm.get(id) ?? -1; return c < 0 ? ["#7a4a14", "#e2a65b"] : [GROUP_COLORS[c % GROUP_COLORS.length], GROUP_COLORS[c % GROUP_COLORS.length]]; };
  const onWheel = (e: React.WheelEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const f = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const mx = vb.x + ((e.clientX - r.left) / r.width) * vb.w, my = vb.y + ((e.clientY - r.top) / r.height) * vb.h;
    const w = Math.min(W * 4, Math.max(200, vb.w * f)), h = (w / vb.w) * vb.h;
    setVb({ x: mx - ((mx - vb.x) * w) / vb.w, y: my - ((my - vb.y) * h) / vb.h, w, h });
  };
  return (
    <div className="ds-vault-graphwrap">
    <div className="ds-vg-legend" aria-label="Gruppen">
      <Segmented label="Färben nach" value={colorBy} onChange={setColorBy} options={[{ value: "gruppe", label: "Gruppen" }, { value: "ast", label: "Sammlungen" }]} />
      {colorBy === "gruppe" ? [...names.entries()].sort((a, b) => a[0] - b[0]).slice(0, 10).map(([c, nm]) => (
        <button key={c} type="button" className={`ds-vg-chip${only === c ? " is-on" : ""}`} onClick={() => setOnly(only === c ? null : c)}><span style={{ background: GROUP_COLORS[c % GROUP_COLORS.length] }} />{nm}</button>
      )) : null}
    </div>
    <svg ref={svg} className="ds-vault-graph" viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Wissensgraph der Ideen"
      onWheel={onWheel} onDoubleClick={() => setVb(fit)}
      onPointerDown={(e) => { if ((e.target as Element).tagName === "svg") { drag.current = { x: e.clientX, y: e.clientY, vb }; (e.currentTarget as Element).setPointerCapture(e.pointerId); } }}
      onPointerMove={(e) => { const d = drag.current; if (!d) return; const r = svg.current!.getBoundingClientRect(); setVb({ ...d.vb, x: d.vb.x - ((e.clientX - d.x) / r.width) * d.vb.w, y: d.vb.y - ((e.clientY - d.y) / r.height) * d.vb.h }); }}
      onPointerUp={() => { drag.current = null; }}>
      {links.map((l, i) => {
        const a = pos.get(l.from), b = pos.get(l.to);
        if (!a || !b) return null;
        const dim = near && !(near.has(l.from) && near.has(l.to));
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={`ds-vg-edge is-${l.kind}${dim || (only !== null && (comm.get(l.from) !== only || comm.get(l.to) !== only)) ? " is-dim" : ""}`} stroke={l.kind === "ast" ? (colorBy === "gruppe" ? groupColor(l.to)[0] : colors.get(l.to)?.[0]) : undefined} />;
      })}
      {map.nodes.map((n) => {
        const p = pos.get(n.id)!;
        const r = n.id === root.id ? 22 : 7 + Math.min(10, kids(n.id) * 1.6);
        const [stroke, fill] = colorBy === "gruppe" ? groupColor(n.id) : colors.get(n.id) ?? ["#888", "#ccc"];
        const dim = (near && !near.has(n.id)) || (hits && !hits.has(n.id)) || (only !== null && comm.get(n.id) !== only);
        return (
          <g key={n.id} className={`ds-vg-node${n.id === sel ? " is-sel" : ""}${dim ? " is-dim" : ""}${n.status === "erledigt" ? " is-done" : ""}`} transform={`translate(${p.x} ${p.y})`}
            onClick={() => onSelect(n.id)} role="button" tabIndex={0} aria-label={n.label} onKeyDown={(e) => { if (e.key === "Enter") onSelect(n.id); }}>
            <circle r={r} fill={fill} stroke={stroke} strokeWidth={n.id === sel ? 4 : 2} />
            <text y={r + 14} textAnchor="middle">{n.label.length > 34 ? `${n.label.slice(0, 32)}…` : n.label}</text>
          </g>
        );
      })}
    </svg>
    </div>
  );
}

// ---------------------------------------------------------------- Bericht und Fragen an den Graphen (wie Graphify)

function Report({ map, answer, onAnswer, onSelect, onShowGraph }: { map: MindMap; answer: Answer | null; onAnswer: (a: Answer | null) => void; onSelect: (id: string) => void; onShowGraph: () => void }) {
  const g = useMemo(() => buildGraph(map), [map]);
  const comm = useMemo(() => communities(g), [g]);
  const names = useMemo(() => communityNames(g, comm), [g, comm]);
  const gods = godNodes(g, 6);
  const sur = surprising(g, comm, map, 6);
  const questions = suggestedQuestions(g, comm, map);
  const [qq, setQq] = useState("");
  const lbl = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  const ask = (text: string) => { setQq(text); onAnswer(query(g, map, text)); };
  const count = (c: string) => g.edges.filter((e) => e.confidence === c).length;
  return (
    <div className="ds-vault-report">
      <form className="ds-vr-ask" onSubmit={(e) => { e.preventDefault(); if (qq.trim()) ask(qq); }}>
        <input className="ds-input" value={qq} onChange={(e) => setQq(e.target.value)} placeholder="Frage an den Graphen, z. B. „Was verbindet Schule mit Musik?“" aria-label="Frage an den Graphen" />
        <Button variant="primary" type="submit">Fragen</Button>
      </form>
      {answer ? (
        <section className="ds-vr-answer" aria-label="Antwort">
          <h3>{answer.title}</h3>
          <ul>{answer.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <div className="ds-row">
            {answer.nodes.length ? <Button onClick={onShowGraph}><Network size={14} />Im Graph zeigen</Button> : null}
            <Button variant="ghost" onClick={() => onAnswer(null)}>Schließen</Button>
          </div>
        </section>
      ) : null}
      <p className="ds-muted">{map.nodes.length} Knoten · {g.edges.length} Verbindungen ({count("EXTRACTED")} gefunden, {count("INFERRED")} vermutet, {count("AMBIGUOUS")} unsicher) · {names.size} Gruppen</p>
      <div className="ds-vr-grid">
        <section><h3>God Nodes</h3><ul>{gods.map((x) => <li key={x.node.id}><button type="button" className="ds-link" onClick={() => onAnswer(explain(g, map, x.node.id, comm, names))}>{x.node.label}</button> <small>{x.degree} Verbindungen</small></li>)}</ul></section>
        <section><h3>Überraschende Verbindungen</h3><ul>{sur.map((s, i) => <li key={i}><button type="button" className="ds-link" onClick={() => onAnswer({ title: `${lbl(s.edge.from)} ↔ ${lbl(s.edge.to)}`, lines: [s.why], nodes: [s.edge.from, s.edge.to] })}>{lbl(s.edge.from)} ↔ {lbl(s.edge.to)}</button><br /><small>{s.why}</small></li>)}{!sur.length ? <li className="ds-muted">Noch keine – mehr Notizen und [[Verweise]] helfen.</li> : null}</ul></section>
        <section><h3>Gruppen</h3><ul>{[...names.entries()].sort((a, b) => a[0] - b[0]).map(([c, nm]) => <li key={c}><b>{nm}</b> <small>{g.nodes.filter((n) => comm.get(n.id) === c).map((n) => n.label).slice(0, 6).join(", ")}</small></li>)}</ul></section>
        <section><h3>Vorgeschlagene Fragen</h3><ul>{questions.map((x) => <li key={x}><button type="button" className="ds-link" onClick={() => ask(x)}>{x}</button></li>)}</ul></section>
      </div>
      {answer?.nodes.length === 1 ? <Button onClick={() => onSelect(answer.nodes[0])}>Notiz öffnen</Button> : null}
    </div>
  );
}

// ---------------------------------------------------------------- Liste

function Tree({ map, sel, q, onSelect }: { map: MindMap; sel: string | null; q: string; onSelect: (id: string) => void }) {
  const hits = q.trim() ? searchVault(map, q, 1000) : null;
  const visible = hits ? new Set(hits.flatMap((n) => pathOf(map, n.id).map((x) => x.id))) : null;
  const colors = colorsOf(map);
  const render = (id: string, depth: number): React.ReactNode => map.nodes.filter((k) => k.parent === id && (!visible || visible.has(k.id))).map((k) => (
    <li key={k.id}>
      <button type="button" className={`ds-vt-item${k.id === sel ? " is-sel" : ""}${k.status === "erledigt" ? " is-done" : ""}`} onClick={() => onSelect(k.id)} style={{ paddingLeft: 10 + depth * 18 }}>
        <span className="ds-vt-dot" style={{ background: colors.get(k.id)?.[0] }} />
        <span className="ds-vt-label">{k.label}</span>
        {k.pinned ? <Pin size={12} aria-label="angeheftet" /> : null}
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

// ---------------------------------------------------------------- Notiz

function NoteView({ map, node, onChange, onClose, onSelect, onOpenTitle, onTag }: {
  map: MindMap; node: MindNode; onChange: (next: MindMap | ((latest: MindMap) => MindMap), msg?: string) => Promise<void>; onClose: () => void; onSelect: (id: string) => void; onOpenTitle: (t: string) => void; onTag: (t: string) => void;
}) {
  const [label, setLabel] = useState(node.label);
  const [note, setNote] = useState(node.note ?? "");
  const [tags, setTags] = useState((node.tags ?? []).join(", "));
  const [mode, setMode] = useState<"edit" | "view">(node.note ? "view" : "edit");
  const [sugg, setSugg] = useState<{ q: string; i: number } | null>(null);
  const [showHist, setShowHist] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const isRoot = node.parent === null;
  const blocked = descendants(map, node.id);
  const id = node.id;
  const latest = (m: MindMap) => m.nodes.find((n) => n.id === id);
  const save = (patch: Partial<MindNode> | ((cur: MindNode) => Partial<MindNode> | null), msg?: string) => void onChange((m) => {
    const cur = latest(m);
    if (!cur) return m;
    const p = typeof patch === "function" ? patch(cur) : patch;
    return p ? editNode(m, id, p) : m;
  }, msg);
  const saveNote = (value = note) => {
    if (value === (node.note ?? "")) return;
    const t = [...new Set([...(node.tags ?? []), ...hashTags(value).map((x) => x.toLowerCase())])];
    setTags(t.join(", "));
    save((cur) => {
      if (value === (cur.note ?? "")) return null;
      const all = [...new Set([...(cur.tags ?? []), ...hashTags(value).map((x) => x.toLowerCase())])];
      return { note: value.trim() ? value : undefined, tags: all.length ? all : undefined };
    });
  };
  const related = vaultLinks(map).filter((l) => l.kind === "verwandt" && (l.from === node.id || l.to === node.id)).map((l) => (l.from === node.id ? l.to : l.from));
  const back = backlinks(map, node.id);
  const name = (id: string) => map.nodes.find((n) => n.id === id)?.label ?? "";
  const exists = (t: string) => map.nodes.some((n) => normalize(n.label) === normalize(t));
  const options = sugg ? (sugg.q ? searchVault(map, sugg.q, 8) : map.nodes.slice(0, 8)).filter((n) => n.id !== node.id) : [];

  const onInput = (v: string) => {
    setNote(v);
    const el = area.current;
    const qy = el ? wikilinkQuery(v.slice(0, el.selectionStart)) : null;
    setSugg(qy === null ? null : { q: qy, i: 0 });
  };
  const insertLink = (n: MindNode) => {
    const el = area.current;
    if (!el) return;
    const pos = el.selectionStart;
    const before = note.slice(0, pos).replace(/\[\[([^\]\n[]{0,60})$/, `[[${n.label}]]`);
    const after = note.slice(pos).replace(/^[^\]\n]*\]\]/, "");
    const v = before + after;
    setNote(v);
    setSugg(null);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(before.length, before.length); });
  };
  const onPreviewClick = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const wl = t.closest<HTMLElement>("[data-wikilink]");
    if (wl) { e.preventDefault(); onOpenTitle(wl.dataset.wikilink!); return; }
    const tag = t.closest<HTMLElement>("[data-tag]");
    if (tag) { e.preventDefault(); onTag(tag.dataset.tag!); }
  };

  return (
    <section className="ds-vault-note" aria-label="Notiz">
      <header className="ds-vnote-head">
        <small>{pathOf(map, node.id).slice(0, -1).map((n) => n.label).join(" › ") || "Mitte"}</small>
        <div className="ds-row">
          <IconButton label={mode === "edit" ? "Vorschau" : "Bearbeiten"} onClick={() => { if (mode === "edit") saveNote(); setMode(mode === "edit" ? "view" : "edit"); }}>{mode === "edit" ? <Eye size={15} /> : <PencilLine size={15} />}</IconButton>
          {!isRoot ? <IconButton label={node.pinned ? "Lösen" : "Anheften"} active={node.pinned} onClick={() => save((cur) => ({ pinned: !cur.pinned || undefined }), node.pinned ? "Gelöst" : "Angeheftet")}>{node.pinned ? <PinOff size={15} /> : <Pin size={15} />}</IconButton> : null}
          {node.history?.length ? <IconButton label="Frühere Fassungen" active={showHist} onClick={() => setShowHist((x) => !x)}><History size={15} /></IconButton> : null}
          <IconButton label="Notiz schließen" onClick={() => { saveNote(); onClose(); }}><X size={15} /></IconButton>
        </div>
      </header>
      <input className="ds-input ds-vd-title" aria-label="Titel" value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} onBlur={() => { if (label.trim() && label.trim() !== node.label) save({ label: label.trim() }); }} />
      {showHist && node.history?.length ? (
        <ul className="ds-vnote-hist" aria-label="Frühere Fassungen">
          {node.history.map((h, i) => (
            <li key={i}><span>{new Date(h.at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</span><span className="ds-vnote-hist-text">{h.note.slice(0, 80)}</span>
              <Button variant="ghost" onClick={() => { setNote(h.note); save({ note: h.note }, "Fassung wiederhergestellt"); setShowHist(false); }}>Wiederherstellen</Button></li>
          ))}
        </ul>
      ) : null}
      {mode === "edit" ? (
        <div className="ds-vnote-editwrap">
          <textarea ref={area} className="ds-input ds-vd-note" aria-label="Notiz" rows={10} value={note} maxLength={20000}
            placeholder={"Markdown: # Überschrift, - Liste, - [ ] Aufgabe, **fett**\n[[ tippen verknüpft andere Notizen, #schlagwort ordnet zu."}
            onChange={(e) => onInput(e.target.value)} onBlur={() => setTimeout(() => { setSugg(null); saveNote(area.current?.value ?? note); }, 150)}
            onKeyDown={(e) => {
              if (!sugg || !options.length) return;
              if (e.key === "ArrowDown") { e.preventDefault(); setSugg({ ...sugg, i: Math.min(options.length - 1, sugg.i + 1) }); }
              if (e.key === "ArrowUp") { e.preventDefault(); setSugg({ ...sugg, i: Math.max(0, sugg.i - 1) }); }
              if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertLink(options[sugg.i]); }
              if (e.key === "Escape") setSugg(null);
            }} />
          {sugg && options.length ? (
            <ul className="ds-vnote-sugg" role="listbox" aria-label="Notiz verknüpfen">
              {options.map((n, i) => <li key={n.id} role="option" aria-selected={i === sugg.i}><button type="button" className={i === sugg.i ? "is-on" : ""} onMouseDown={(e) => { e.preventDefault(); insertLink(n); }}>{n.label}<small>{pathOf(map, n.id).slice(1, -1).map((x) => x.label).join(" › ")}</small></button></li>)}
            </ul>
          ) : null}
        </div>
      ) : (
        <div className="ds-vnote-md" onClick={onPreviewClick} onDoubleClick={() => setMode("edit")}
          dangerouslySetInnerHTML={{ __html: note.trim() ? renderMarkdown(note, { exists }) : '<p class="ds-muted">Noch keine Notiz – doppelt tippen zum Schreiben.</p>' }} />
      )}
      {!isRoot ? (
        <div className="ds-vd-grid">
          <label>Status
            <select className="ds-input" value={node.status ?? "neu"} onChange={(e) => save({ status: e.target.value as MindNode["status"] })}>
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Sammlung / Ast
            <select className="ds-input" value={node.parent ?? ""} onChange={(e) => { const to = e.target.value; void onChange((m) => moveNode(m, id, to), "Verschoben"); }}>
              {map.nodes.filter((n) => n.id !== node.id && !blocked.has(n.id)).map((n) => <option key={n.id} value={n.id}>{pathOf(map, n.id).map((x) => x.label).join(" › ")}</option>)}
            </select>
          </label>
          <label className="is-wide">Schlagwörter
            <input className="ds-input" value={tags} placeholder="z. B. nexus, geld" onChange={(e) => setTags(e.target.value)}
              onBlur={() => { const t = [...new Set(tags.split(/[,\s]+/).map((x) => x.replace(/^#/, "").trim().toLowerCase()).filter(Boolean))]; if (t.join(",") !== (node.tags ?? []).join(",")) save({ tags: t.length ? t : undefined }); }} />
          </label>
        </div>
      ) : null}
      {back.length ? <div className="ds-vd-related"><GitBranch size={14} aria-hidden="true" /> Verweist hierher: {back.map((n) => <button key={n.id} type="button" className="ds-link" onClick={() => onSelect(n.id)}>{n.label}</button>)}</div> : null}
      {related.length ? <div className="ds-vd-related"><Network size={14} aria-hidden="true" /> Verwandt: {related.slice(0, 8).map((id) => <button key={id} type="button" className="ds-link" onClick={() => onSelect(id)}>{name(id)}</button>)}</div> : null}
      {map.nodes.some((n) => n.parent === node.id) ? <div className="ds-vd-related"><List size={14} aria-hidden="true" /> Unterpunkte: {map.nodes.filter((n) => n.parent === node.id).slice(0, 20).map((n) => <button key={n.id} type="button" className="ds-link" onClick={() => onSelect(n.id)}>{n.label}</button>)}</div> : null}
      <small className="ds-vd-meta">{node.created ? `Angelegt ${new Date(node.created).toLocaleDateString("de-DE")}` : ""}{node.updated ? ` · geändert ${new Date(node.updated).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}` : ""}{node.source ? ` · Herkunft: ${node.source.split(":")[0]}` : ""}</small>
      {!isRoot ? (
        <Button variant="danger" onClick={() => { if (confirm(`„${node.label}“${map.nodes.some((n) => n.parent === node.id) ? " mit allen Unterpunkten" : ""} löschen?`)) { void onChange((m) => removeNode(m, id), "Gelöscht"); onClose(); } }}>
          <Trash2 size={15} />Löschen
        </Button>
      ) : null}
    </section>
  );
}

// ---------------------------------------------------------------- Schnellsuche (Strg+K)

function QuickSwitcher({ map, onClose, onOpen, onCreate }: { map: MindMap; onClose: () => void; onOpen: (id: string) => void; onCreate: (title: string) => void }) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const list = q.trim() ? searchVault(map, q, 20) : recent(map, 12);
  const canCreate = q.trim() && !list.some((n) => normalize(n.label) === normalize(q));
  const total = list.length + (canCreate ? 1 : 0);
  const pick = (k: number) => { if (k < list.length) onOpen(list[k].id); else if (canCreate) onCreate(q.trim()); };
  return (
    <Modal title="Notiz suchen oder anlegen" onClose={onClose}>
      <input className="ds-input ds-cmd-input" autoFocus placeholder="Titel, Text oder #schlagwort …" value={q} aria-label="Notiz suchen" role="combobox" aria-expanded="true" aria-controls="ds-vq-list"
        onChange={(e) => { setQ(e.target.value); setI(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(total - 1, x + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
          if (e.key === "Enter") { e.preventDefault(); pick(i); }
        }} />
      <ul className="ds-cmd-list" id="ds-vq-list" role="listbox">
        {list.map((n, k) => (
          <li key={n.id} role="option" aria-selected={k === i}>
            <button type="button" className={k === i ? "is-on" : ""} onMouseEnter={() => setI(k)} onClick={() => pick(k)}>
              <span className="ds-cmd-group">{pathOf(map, n.id).slice(1, -1).map((x) => x.label).join(" › ") || (n.parent ? "" : "Mitte")}</span><span className="ds-cmd-label">{n.label}</span>
            </button>
          </li>
        ))}
        {canCreate ? <li role="option" aria-selected={i === list.length}><button type="button" className={i === list.length ? "is-on" : ""} onMouseEnter={() => setI(list.length)} onClick={() => pick(list.length)}><span className="ds-cmd-group">Neu</span><span className="ds-cmd-label">„{q.trim()}“ anlegen</span></button></li> : null}
        {!total ? <li className="ds-muted">Tippe, um zu suchen.</li> : null}
      </ul>
    </Modal>
  );
}

function NewNoteDialog({ map, defaultParent, onClose, onCreate }: { map: MindMap; defaultParent?: string; onClose: () => void; onCreate: (title: string, template: string, parent?: string) => void }) {
  const [t, setT] = useState("");
  const [tpl, setTpl] = useState("idee");
  const [parent, setParent] = useState(defaultParent ?? "");
  const go = () => { if (t.trim()) onCreate(t.trim(), tpl, parent || undefined); };
  return (
    <Modal title="Neue Notiz" onClose={onClose} footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={go} disabled={!t.trim()}>Anlegen</Button></>}>
      <div className="ds-vd-grid">
        <label className="is-wide">Titel<input className="ds-input" autoFocus value={t} maxLength={200} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") go(); }} /></label>
        <label>Vorlage
          <select className="ds-input" value={tpl} onChange={(e) => setTpl(e.target.value)}>{NOTE_TEMPLATES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        </label>
        <label>Sammlung / Ast
          <select className="ds-input" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">automatisch einsortieren</option>
            {map.nodes.map((n) => <option key={n.id} value={n.id}>{pathOf(map, n.id).map((x) => x.label).join(" › ")}</option>)}
          </select>
        </label>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Vorschläge

function Suggestions({ items, onApply, onDismiss, onSelect }: { items: Suggestion[]; onApply: (s: Suggestion) => void; onDismiss: (s: Suggestion) => void; onSelect: (id: string) => void }) {
  if (!items.length) return <p className="ds-vault-ok"><Sparkles size={14} aria-hidden="true" /> Alles aufgeräumt.</p>;
  const action = (s: Suggestion) => (s.kind === "doppelt" ? "Zusammenführen" : s.kind === "verschieben" ? "Verschieben" : "Ansehen");
  const focus = (s: Suggestion) => ("id" in s ? s.id : s.a);
  return (
    <section className="ds-vault-sugg ds-vn-sec" aria-label="Vorschläge zum Aufräumen">
      <h3><Sparkles size={13} aria-hidden="true" /> Aufräumen ({items.length})</h3>
      <ul>
        {items.slice(0, 8).map((s, i) => (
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
