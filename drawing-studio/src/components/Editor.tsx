// Der Editor: Excalidraw als Zeichen-Engine, darum herum die Nexus-Oberfläche
// (oben Dokument/Status/Aktionen, links Werkzeuge, rechts Eigenschaften), lokales Speichern, Abgleich.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Excalidraw, CaptureUpdateAction, convertToExcalidrawElements, Sidebar, MainMenu } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, AppState, BinaryFiles, BinaryFileData } from "@excalidraw/excalidraw/types";
import type { ExcalidrawElement, OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ArrowLeft, Undo2, Redo2, ZoomIn, ZoomOut, Maximize, Download, Share2, Settings, PanelRight, Command, Presentation as PresentIcon, MoreHorizontal, History, Keyboard, Fullscreen, Save, Library, Search, Wand2, LayoutTemplate, Blocks, Network } from "lucide-react";
import type { DrawingDoc, DrawingContent } from "../core/doc.ts";
import { sceneFingerprint, mergeElements } from "../core/merge.ts";
import type { RawElement } from "../core/structured.ts";
import { toSkeleton } from "../core/structured.ts";
import { TEMPLATES } from "../core/templates.ts";
import { COMPONENTS } from "../core/components.ts";
import { localStore } from "../lib/localStore.ts";
import { sync } from "../lib/sync.ts";
import { thumbnail } from "../lib/exporters.ts";
import { desktopBackup, toggleFullscreen, isTouch } from "../lib/platform.ts";
import { prefs, setPrefs, usePrefs } from "../lib/prefs.ts";
import { applyLayerState, insertSkeleton, autoLayout } from "../lib/scene.ts";
import { actions } from "../lib/keys.ts";
import { IconButton, Menu, toast, toastError } from "./ui.tsx";
import { SyncBadge, useAccount } from "./Status.tsx";
import { ToolRail } from "./ToolRail.tsx";
import { Inspector } from "./Inspector.tsx";
import { ComponentsDialog, DiagramDialog, ExportDialog, SettingsDialog, ShareDialog, ShortcutsDialog, VersionsDialog } from "./Dialogs.tsx";
import { TemplateGallery } from "./Overview.tsx";
import { CommandMenu, type Command as Cmd } from "./CommandMenu.tsx";
import { Onboarding } from "./Onboarding.tsx";
import { Presentation } from "./Presentation.tsx";
import { MindmapPanel } from "./MindmapPanel.tsx";
import { patchDoc } from "../lib/docs.ts";

type Api = ExcalidrawImperativeAPI;
type Dialog = null | "export" | "share" | "settings" | "diagram" | "versions" | "keys" | "templates" | "components" | "command";
const SIDEBAR = "nexus";
/** Gelöschte Elemente (für Sync nötig) nach 30 Tagen endgültig entfernen */
const PRUNE_MS = 30 * 24 * 3600 * 1000;

export function Editor({ docId, readOnlyDoc, onBack }: { docId?: string; readOnlyDoc?: DrawingDoc; onBack: () => void }) {
  const [doc, setDoc] = useState<DrawingDoc | null>(readOnlyDoc ?? null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (readOnlyDoc || !docId) return;
    let off = false;
    localStore.getDoc(docId).then((d) => { if (off) return; if (d) setDoc(d); else setMissing(true); }).catch((e) => { toastError(e); setMissing(true); });
    return () => { off = true; };
  }, [docId, readOnlyDoc]);
  if (missing) return <div className="ds-empty ds-full">Diese Zeichnung gibt es auf diesem Gerät nicht (mehr). <button type="button" className="ds-link" onClick={onBack}>Zur Übersicht</button></div>;
  if (!doc) return <div className="ds-boot" role="status">Zeichnung wird geladen …</div>;
  return <EditorInner key={doc.id} initial={doc} readOnly={!!readOnlyDoc || doc.role === "view"} isPublic={!!readOnlyDoc} onBack={onBack} />;
}

function initialScene(d: DrawingDoc) {
  const c = d.content;
  let elements = c.elements as unknown as ExcalidrawElement[];
  let converted = false;
  if (c.skeleton?.length) {
    elements = [...elements, ...(convertToExcalidrawElements(c.skeleton as never, { regenerateIds: false }) as ExcalidrawElement[])];
    converted = true;
  }
  const p = prefs();
  const as = c.appState;
  return {
    converted,
    data: {
      elements,
      files: Object.fromEntries(Object.entries(c.files).map(([k, f]) => [k, f])) as unknown as BinaryFiles,
      appState: {
        viewBackgroundColor: as.viewBackgroundColor ?? p.background,
        theme: as.theme ?? p.canvasTheme,
        gridModeEnabled: as.gridModeEnabled ?? p.grid,
        gridSize: as.gridSize ?? 20,
        gridStep: as.gridStep ?? 5,
        objectsSnapModeEnabled: as.objectsSnapModeEnabled ?? p.snap,
        currentItemRoughness: p.defaultRoughness,
        currentItemFontFamily: p.defaultFont as never,
        currentItemStrokeWidth: 2,
        currentItemRoundness: "round" as const,
        currentItemArrowType: "round" as const,
        ...(typeof as.scrollX === "number" ? { scrollX: as.scrollX, scrollY: as.scrollY } : {}),
        ...(typeof as.zoom === "number" ? { zoom: { value: as.zoom as never } } : {}),
        penMode: p.penMode === "pen",
        name: d.title,
      },
      scrollToContent: typeof as.scrollX !== "number",
    },
  };
}

function EditorInner({ initial, readOnly, isPublic, onBack }: { initial: DrawingDoc; readOnly: boolean; isPublic: boolean; onBack: () => void }) {
  const [api, setApi] = useState<Api | null>(null);
  // Nur für automatisierte Tests (E2E): Zugriff auf die Szene, wenn ausdrücklich eingeschaltet.
  useEffect(() => {
    if (!api || localStorage.getItem("ds:e2e") !== "1") return;
    window.__ds = { api, docId: initial.id };
    return () => { delete window.__ds; };
  }, [api, initial.id]);
  const [doc, setDocState] = useState(initial);
  const docRef = useRef(initial);
  const setDoc = (d: DrawingDoc) => { docRef.current = d; setDocState(d); };
  const [dialog, setDialog] = useState<Dialog>(null);
  const [presenting, setPresenting] = useState(false);
  const [mindmapOpen, setMindmapOpen] = useState(false);
  const [saveState, setSaveState] = useState<"saved" | "saving" | "error">("saved");
  const [tick, setTick] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [sidebarOpen, setSidebarOpen] = useState(() => !isTouch() && window.innerWidth >= 1100);
  const p = usePrefs();
  const acc = useAccount();
  const init = useMemo(() => initialScene(initial), [initial]);
  const lastFp = useRef<string>("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thumbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uiTimer = useRef<number | null>(null);
  const known = useRef<Set<string>>(new Set(init.data.elements.map((e) => e.id)));
  const selKey = useRef("");

  // ------------------------------------------------ Speichern (lokal, entprellt) + Abgleich anstoßen
  const buildContent = useCallback((a: Api): DrawingContent => {
    const now = Date.now();
    const els = a.getSceneElementsIncludingDeleted().filter((e) => !e.isDeleted || now - (e.updated ?? now) < PRUNE_MS);
    const used = new Set(els.filter((e) => e.type === "image" && !e.isDeleted).map((e) => (e as { fileId?: string }).fileId));
    const files: DrawingContent["files"] = {};
    for (const [id, f] of Object.entries(a.getFiles())) if (used.has(id)) files[id] = { id, mimeType: f.mimeType, dataURL: f.dataURL, created: f.created };
    const st = a.getAppState();
    const cur = docRef.current.content;
    return {
      ...cur, skeleton: undefined, elements: els as unknown as RawElement[], files,
      appState: { viewBackgroundColor: st.viewBackgroundColor, theme: st.theme, gridModeEnabled: st.gridModeEnabled, gridSize: st.gridSize, gridStep: st.gridStep,
        objectsSnapModeEnabled: st.objectsSnapModeEnabled, scrollX: st.scrollX, scrollY: st.scrollY, zoom: st.zoom.value },
    };
  }, []);

  const flush = useCallback(async (opts: { contentChanged: boolean } = { contentChanged: true }) => {
    if (!api || readOnly) return;
    if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
    const content = buildContent(api);
    const latest = (await localStore.getDoc(docRef.current.id)) ?? docRef.current;
    const next: DrawingDoc = {
      ...latest, title: docRef.current.title, content,
      ...(opts.contentChanged ? { dirty: true, updatedAt: new Date().toISOString(), elementCount: content.elements.filter((e) => !e.isDeleted).length } : {}),
    };
    try {
      await localStore.putDoc(next);
      setDoc(next);
      setSaveState("saved");
      if (opts.contentChanged) { sync.schedule(2500); desktopBackup(next); }
    } catch (e) {
      setSaveState("error");
      toastError(e, "Lokales Speichern fehlgeschlagen: ");
    }
  }, [api, readOnly, buildContent]);

  const scheduleThumb = useCallback(() => {
    if (thumbTimer.current) clearTimeout(thumbTimer.current);
    thumbTimer.current = setTimeout(async () => {
      if (!api) return;
      const t = await thumbnail(api);
      const cur = await localStore.getDoc(docRef.current.id);
      if (cur && t !== cur.thumb) { const n = { ...cur, thumb: t }; await localStore.putDoc(n); docRef.current = { ...docRef.current, thumb: t }; }
    }, 6000);
  }, [api]);

  // Vorlage/Skelett wurde beim Öffnen umgewandelt → sofort speichern
  useEffect(() => { if (api && init.converted) { void flush(); setTimeout(() => api.scrollToContent(undefined, { fitToContent: true }), 50); } }, [api, init.converted, flush]);

  const onChange = useCallback((elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
    if (readOnly || !api) return;
    const fp = `${sceneFingerprint(elements as never)}|${Object.keys(files).length}|${appState.viewBackgroundColor}|${appState.gridModeEnabled}`;
    if (fp !== lastFp.current) {
      const first = lastFp.current === "";
      lastFp.current = fp;
      if (!first) {
        setSaveState("saving");
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => void flush(), 350);
        scheduleThumb();
      }
      // neue Elemente der aktiven Ebene zuordnen
      const active = docRef.current.content.meta.activeLayer ?? "default";
      if (!appState.newElement && !appState.editingTextElement && !appState.editingLinearElement) {
        const fresh = elements.filter((e) => !known.current.has(e.id));
        fresh.forEach((e) => known.current.add(e.id));
        if (active !== "default" && fresh.some((e) => !e.customData?.layer)) {
          const ids = new Set(fresh.filter((e) => !e.customData?.layer).map((e) => e.id));
          api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map((e) => (ids.has(e.id) ? { ...e, customData: { ...(e.customData ?? {}), layer: active } } : e)) as never, captureUpdate: CaptureUpdateAction.NEVER });
        }
      }
    }
    // Oberfläche nur bei Auswahl-/Zoom-Wechsel neu zeichnen (nicht bei jeder Mausbewegung)
    const key = `${Object.keys(appState.selectedElementIds).join(",")}|${appState.activeTool.type}|${appState.zoom.value.toFixed(2)}|${fp}`;
    if (key !== selKey.current) {
      selKey.current = key;
      if (uiTimer.current === null) uiTimer.current = requestAnimationFrame(() => { uiTimer.current = null; setTick((t) => t + 1); setZoom(api.getAppState().zoom.value); });
    }
  }, [api, readOnly, flush, scheduleThumb]);

  // Beim Verlassen/Verstecken sofort speichern (Absturz-/Schließ-Schutz)
  useEffect(() => {
    const hide = () => { if (document.visibilityState === "hidden") void flush({ contentChanged: !!saveTimer.current }); };
    const unload = () => { if (saveTimer.current) void flush(); };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", unload);
    return () => { document.removeEventListener("visibilitychange", hide); window.removeEventListener("pagehide", unload); if (saveTimer.current) void flush(); };
  }, [flush]);

  // Fernänderungen (anderes Gerät / Zusammenführung) in die offene Szene übernehmen
  useEffect(() => {
    sync.activeId = initial.id;
    const off = sync.onDoc((d) => {
      if (d.id !== initial.id || !api) return;
      const cur = api.getSceneElementsIncludingDeleted();
      const m = mergeElements(cur as never, d.content.elements as never);
      if (m.changedLocal) {
        const missingFiles = Object.values(d.content.files).filter((f) => !api.getFiles()[f.id]);
        if (missingFiles.length) api.addFiles(missingFiles as unknown as BinaryFileData[]);
        api.updateScene({ elements: m.elements as never, captureUpdate: CaptureUpdateAction.NEVER });
        toast("Änderungen von einem anderen Gerät übernommen", "info");
      }
      setDoc({ ...docRef.current, rev: d.rev, title: d.title, role: d.role, content: { ...docRef.current.content, meta: d.content.meta } });
    });
    return () => { off(); if (sync.activeId === initial.id) sync.activeId = null; };
  }, [api, initial.id]);

  // Stift-Modus aus den Einstellungen
  useEffect(() => {
    if (!api) return;
    if (p.penMode === "pen") api.updateScene({ appState: { penMode: true, penDetected: true } as never, captureUpdate: CaptureUpdateAction.NEVER });
    else if (p.penMode === "touch") api.updateScene({ appState: { penMode: false } as never, captureUpdate: CaptureUpdateAction.NEVER });
  }, [api, p.penMode]);

  // Ebenen-Zustand anwenden, wenn sich die Ebenenliste ändert
  const layers = doc.content.meta.layers;
  useEffect(() => { if (api) applyLayerState(api, layers); }, [api, layers]);

  const updateMeta = useCallback(async (meta: DrawingContent["meta"]) => {
    const next = { ...docRef.current, content: { ...docRef.current.content, meta } };
    setDoc(next);
    await flush();
  }, [flush]);

  // ------------------------------------------------ Aktionen
  const undo = actions.undo;
  const redo = actions.redo;
  const setZoomTo = (z: number) => {
    if (!api) return;
    const st = api.getAppState();
    const nz = Math.min(30, Math.max(0.1, z));
    const cx = st.width / 2, cy = st.height / 2;
    api.updateScene({ appState: { zoom: { value: nz as never }, scrollX: st.scrollX + cx / nz - cx / st.zoom.value, scrollY: st.scrollY + cy / nz - cy / st.zoom.value }, captureUpdate: CaptureUpdateAction.NEVER });
    setZoom(nz);
  };
  const fit = () => api?.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.9, animate: true });
  const saveVersion = async () => {
    await flush();
    if (!acc.backend) { toast("Lokal gespeichert. Für Versionen in Nexus anmelden.", "ok"); return; }
    try { await sync.push(docRef.current.id, "manual"); toast("Version gespeichert", "ok"); } catch (e) { toastError(e, "Version nicht gespeichert: "); }
  };
  const rename = async (title: string) => {
    const t = title.trim() || "Unbenannte Zeichnung";
    if (t === docRef.current.title) return;
    setDoc({ ...docRef.current, title: t });
    await patchDoc(docRef.current.id, { title: t });
  };
  const toggleSidebar = () => { const n = !sidebarOpen; setSidebarOpen(n); api?.toggleSidebar({ name: SIDEBAR, force: n }); };
  const activeLayer = doc.content.meta.activeLayer ?? "default";
  // Der dunkle Canvas zeigt Farben invertiert – bei dunklen Overlays darauf hinweisen
  const overlayHint = (category: string) => {
    if (category !== "Overlay" || !api || api.getAppState().theme !== "dark") return;
    toast("Overlays sind dunkel gestaltet. Der dunkle Canvas zeigt Farben umgekehrt an – im hellen Canvas siehst du die echten Farben (Export ist immer echt).", "info",
      { label: "Heller Canvas", run: () => api.updateScene({ appState: { theme: "light" }, captureUpdate: CaptureUpdateAction.NEVER }) }, 9000);
  };

  const commands: Cmd[] = useMemo(() => [
    { id: "export", label: "Exportieren …", group: "Datei", run: () => setDialog("export"), hint: "Strg+Umschalt+E" },
    { id: "share", label: "Teilen …", group: "Datei", run: () => setDialog("share") },
    { id: "save", label: "Version speichern", group: "Datei", run: saveVersion, hint: "Strg+S" },
    { id: "versions", label: "Versionen anzeigen", group: "Datei", run: () => setDialog("versions") },
    { id: "diagram", label: "Diagramm aus Text / Mermaid / JSON", group: "Einfügen", run: () => setDialog("diagram") },
    { id: "templates", label: "Vorlage einfügen …", group: "Einfügen", run: () => setDialog("templates") },
    { id: "components", label: "Komponente einfügen …", group: "Einfügen", run: () => setDialog("components") },
    { id: "mindmap-input", label: "Mindmap: Begriffe eingeben und einordnen", group: "Einfügen", run: () => setMindmapOpen(true) },
    { id: "library", label: "Bibliothek (eigene Elemente)", group: "Einfügen", run: () => api?.toggleSidebar({ name: "default", tab: "library", force: true }) },
    { id: "search", label: "In der Zeichnung suchen", group: "Ansicht", run: () => api?.toggleSidebar({ name: "default", tab: "search", force: true }), hint: "Strg+F" },
    ...(["down", "right", "tree", "mindmap"] as const).map((m) => ({ id: `layout-${m}`, label: `Auto-Layout: ${({ down: "Ablauf nach unten", right: "Ablauf nach rechts", tree: "Baum", mindmap: "Mindmap" })[m]}`, group: "Anordnen", run: () => { if (api) { const r = autoLayout(api, m); toast(r.moved ? `${r.moved} Elemente angeordnet` : "Mindestens zwei Formen nötig", r.moved ? "ok" : "info"); } } })),
    { id: "fit", label: "Alles einpassen", group: "Ansicht", run: fit, hint: "Umschalt+1" },
    { id: "grid", label: "Raster ein/aus", group: "Ansicht", run: () => api && api.updateScene({ appState: { gridModeEnabled: !api.getAppState().gridModeEnabled }, captureUpdate: CaptureUpdateAction.NEVER }), hint: "Strg+'" },
    { id: "snap", label: "Magnetisches Ausrichten ein/aus", group: "Ansicht", run: () => api && api.updateScene({ appState: { objectsSnapModeEnabled: !api.getAppState().objectsSnapModeEnabled }, captureUpdate: CaptureUpdateAction.NEVER }) },
    { id: "theme", label: "Heller / dunkler Canvas", group: "Ansicht", run: () => api && api.updateScene({ appState: { theme: api.getAppState().theme === "dark" ? "light" : "dark" }, captureUpdate: CaptureUpdateAction.NEVER }) },
    { id: "present", label: "Präsentieren", group: "Ansicht", run: () => setPresenting(true), hint: "Alt+P" },
    { id: "fullscreen", label: "Vollbild", group: "Ansicht", run: () => void toggleFullscreen() },
    { id: "panel", label: "Eigenschaften-Leiste ein/aus", group: "Ansicht", run: toggleSidebar },
    { id: "keys", label: "Tastenkürzel", group: "Hilfe", run: () => setDialog("keys"), hint: "?" },
    { id: "onboarding", label: "Einführung zeigen", group: "Hilfe", run: () => setPrefs({ onboardingDone: false }) },
    { id: "settings", label: "Einstellungen", group: "Hilfe", run: () => setDialog("settings") },
    { id: "back", label: "Zur Übersicht", group: "Datei", run: onBack },
    ...TEMPLATES.map((t) => ({ id: `tpl-${t.id}`, label: `Vorlage: ${t.name}`, group: "Vorlagen", run: () => { if (api) { insertSkeleton(api, toSkeleton(t.build()), { layer: activeLayer }); overlayHint(t.category); } } })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [api, activeLayer, sidebarOpen]);

  // Globale Tastenkürzel (vor Excalidraw abfangen, z. B. Strg+S speichert sonst als Datei)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName) || (e.target as HTMLElement)?.isContentEditable;
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); e.stopPropagation(); if (!readOnly) void saveVersion(); return; }
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); e.stopPropagation(); setDialog("command"); return; }
      if (mod && e.shiftKey && e.key.toLowerCase() === "e") { e.preventDefault(); e.stopPropagation(); setDialog("export"); return; }
      if (typing) return;
      if (e.altKey && e.shiftKey && e.code === "KeyA" && api && !readOnly) { e.preventDefault(); e.stopPropagation(); autoLayout(api, "down"); return; }
      if (e.altKey && e.code === "KeyP") { e.preventDefault(); e.stopPropagation(); setPresenting(true); return; }
      if (e.key === "?" && !mod) { e.preventDefault(); e.stopPropagation(); setDialog("keys"); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, readOnly]);

  // iPad/Safari: Seiten-Zoom per Geste unterbinden (Excalidraw zoomt selbst)
  useEffect(() => {
    const stop = (e: Event) => e.preventDefault();
    document.addEventListener("gesturestart", stop as EventListener, { passive: false });
    document.addEventListener("gesturechange", stop as EventListener, { passive: false });
    return () => { document.removeEventListener("gesturestart", stop as EventListener); document.removeEventListener("gesturechange", stop as EventListener); };
  }, []);

  useEffect(() => { if (api && sidebarOpen) api.toggleSidebar({ name: SIDEBAR, force: true }); }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = api ? api.getSceneElements().filter((e) => api.getAppState().selectedElementIds[e.id]) : [];

  return (
    <div className={`ds-editor${readOnly ? " is-readonly" : ""}${presenting ? " is-presenting" : ""}`} data-tick={tick}>
      <header className="ds-top" aria-label="Dokument">
        <IconButton label="Zur Übersicht" onClick={async () => { await flush({ contentChanged: !!saveTimer.current }); onBack(); }}><ArrowLeft size={18} /></IconButton>
        <span className="ds-logo is-small" aria-hidden="true" />
        {readOnly ? <h1 className="ds-title-ro" title={doc.title}>{doc.title}<small>{isPublic ? "Nur ansehen" : "Mit dir geteilt · nur lesen"}</small></h1> : (
          <input className="ds-title" aria-label="Dokumentname" defaultValue={doc.title} maxLength={200} key={doc.title}
            onBlur={(e) => void rename(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { (e.target as HTMLInputElement).value = doc.title; (e.target as HTMLInputElement).blur(); } }} />
        )}
        {!isPublic ? <SyncBadge local={saveState === "saving" ? "saving" : saveState === "error" ? "error" : "saved"} /> : null}
        <div className="ds-spacer" />
        {!readOnly ? <div className="ds-group" role="group" aria-label="Verlauf">
          <IconButton label="Rückgängig (Strg+Z)" onClick={undo}><Undo2 size={18} /></IconButton>
          <IconButton label="Wiederholen (Strg+Y)" onClick={redo}><Redo2 size={18} /></IconButton>
        </div> : null}
        <div className="ds-group ds-zoom" role="group" aria-label="Zoom">
          <IconButton label="Verkleinern" onClick={() => setZoomTo(zoom / 1.2)}><ZoomOut size={18} /></IconButton>
          <button type="button" className="ds-zoom-val" title="Auf 100 % setzen" onClick={() => setZoomTo(1)}>{Math.round(zoom * 100)} %</button>
          <IconButton label="Vergrößern" onClick={() => setZoomTo(zoom * 1.2)}><ZoomIn size={18} /></IconButton>
          <IconButton label="Alles einpassen (Umschalt+1)" onClick={fit}><Maximize size={18} /></IconButton>
        </div>
        <IconButton label="Befehlsmenü (Strg+K)" onClick={() => setDialog("command")} className="ds-hide-sm"><Command size={18} /></IconButton>
        <IconButton label="Präsentieren (Alt+P)" onClick={() => setPresenting(true)} className="ds-hide-sm"><PresentIcon size={18} /></IconButton>
        <button type="button" className="ds-btn ds-btn-default ds-top-btn" aria-label="Export" title="Exportieren (Strg+Umschalt+E)" onClick={() => setDialog("export")}><Download size={16} /><span>Export</span></button>
        {!isPublic ? <button type="button" className="ds-btn ds-btn-primary ds-top-btn" aria-label="Teilen" title="Teilen" onClick={() => setDialog("share")}><Share2 size={16} /><span>Teilen</span></button> : null}
        <Menu trigger={(t) => <IconButton label="Mehr" onClick={t}><MoreHorizontal size={18} /></IconButton>} items={[
          ...(!readOnly ? [{ label: "Version speichern", icon: <Save size={15} />, hint: "Strg+S", onSelect: saveVersion }] : []),
          { label: "Versionen", icon: <History size={15} />, onSelect: () => setDialog("versions") },
          ...(!readOnly ? [
            { label: "Diagramm aus Text", icon: <Wand2 size={15} />, onSelect: () => setDialog("diagram") },
            { label: "Vorlage einfügen", icon: <LayoutTemplate size={15} />, onSelect: () => setDialog("templates") },
            { label: "Komponenten", icon: <Blocks size={15} />, onSelect: () => setDialog("components") },
            { label: "Mindmap-Eingabe", icon: <Network size={15} />, onSelect: () => setMindmapOpen(true) },
            { label: "Bibliothek", icon: <Library size={15} />, onSelect: () => api?.toggleSidebar({ name: "default", tab: "library", force: true }) },
          ] : []),
          { label: "Suchen", icon: <Search size={15} />, hint: "Strg+F", onSelect: () => api?.toggleSidebar({ name: "default", tab: "search", force: true }) },
          "sep",
          { label: "Präsentieren", icon: <PresentIcon size={15} />, onSelect: () => setPresenting(true) },
          { label: "Vollbild", icon: <Fullscreen size={15} />, onSelect: () => void toggleFullscreen() },
          { label: "Tastenkürzel", icon: <Keyboard size={15} />, hint: "?", onSelect: () => setDialog("keys") },
          { label: "Einstellungen", icon: <Settings size={15} />, onSelect: () => setDialog("settings") },
        ]} />
        {!readOnly ? <IconButton label="Eigenschaften-Leiste" active={sidebarOpen} onClick={toggleSidebar}><PanelRight size={18} /></IconButton> : null}
      </header>

      <div className="ds-body">
        {!readOnly && api ? <ToolRail api={api} tick={tick} activeLayer={activeLayer} onDiagram={() => setDialog("diagram")} onTemplates={() => setDialog("templates")} onComponents={() => setDialog("components")} onMindmap={() => setMindmapOpen(true)} /> : null}
        <div className="ds-canvas">
          <Excalidraw
            excalidrawAPI={setApi}
            initialData={init.data as never}
            onChange={onChange}
            viewModeEnabled={readOnly || presenting}
            zenModeEnabled={presenting}
            langCode="de-DE"
            theme={init.data.appState.theme}
            name={doc.title}
            autoFocus
            handleKeyboardGlobally
            UIOptions={{ dockedSidebarBreakpoint: 0, canvasActions: { loadScene: false, export: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: null, clearCanvas: !readOnly, changeViewBackgroundColor: !readOnly } }}
            onLibraryChange={(items) => { void localStore.set("library", items); }}
          >
            <MainMenu>
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.DefaultItems.Help />
            </MainMenu>
            {!readOnly ? (
              <Sidebar name={SIDEBAR} docked={!isTouch() || window.innerWidth >= 1100} onDock={() => {}} className="ds-sidebar" onStateChange={(s) => setSidebarOpen(!!s && s.name === SIDEBAR)}>
                <Sidebar.Header><span className="ds-side-title">Eigenschaften</span></Sidebar.Header>
                {api ? <Inspector api={api} tick={tick} selection={sel} doc={doc} onMeta={updateMeta} /> : null}
              </Sidebar>
            ) : null}
          </Excalidraw>
          {mindmapOpen && !readOnly && !presenting && api ? <MindmapPanel api={api} layer={activeLayer} tick={tick} onClose={() => setMindmapOpen(false)} /> : null}
        </div>
      </div>

      {dialog === "export" && api ? <ExportDialog api={api} doc={{ ...doc, content: buildContent(api) }} onClose={() => setDialog(null)} /> : null}
      {dialog === "share" ? <ShareDialog doc={doc} onClose={() => setDialog(null)} onChanged={(pt) => setDoc({ ...docRef.current, ...pt })} /> : null}
      {dialog === "settings" ? <SettingsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "diagram" && api ? <DiagramDialog api={api} layer={activeLayer} onClose={() => setDialog(null)} /> : null}
      {dialog === "versions" ? <VersionsDialog doc={doc} onClose={() => setDialog(null)} onRestored={() => { void sync.run(); }} /> : null}
      {dialog === "keys" ? <ShortcutsDialog onClose={() => setDialog(null)} /> : null}
      {dialog === "components" && api ? <ComponentsDialog onClose={() => setDialog(null)} onPick={(id) => { const c = COMPONENTS.find((x) => x.id === id)!; insertSkeleton(api, toSkeleton(c.build()), { layer: activeLayer }); setDialog(null); overlayHint(c.category); }} /> : null}
      {dialog === "templates" && api ? <TemplateGallery onClose={() => setDialog(null)} onPick={(id) => { const t = TEMPLATES.find((x) => x.id === id)!; insertSkeleton(api, toSkeleton(t.build()), { layer: activeLayer }); setDialog(null); setTimeout(fit, 50); overlayHint(t.category); }} /> : null}
      {dialog === "command" ? <CommandMenu commands={readOnly ? commands.filter((c) => ["Ansicht", "Hilfe", "Datei"].includes(c.group) && !["save", "share"].includes(c.id)) : commands} onClose={() => setDialog(null)} /> : null}
      {presenting && api ? <Presentation api={api} onExit={() => setPresenting(false)} /> : null}
      {!readOnly && !presenting && !p.onboardingDone ? <Onboarding /> : null}
    </div>
  );
}
