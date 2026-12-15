// Schreibprobe: zufällige Aufgabe oben, Schreibfläche, Leiste unten – wie das Original-Artefakt
// „Schreibprobe – Aufgaben auf dem iPad“. Pencil hat Vorrang (Handballen/Finger werden ignoriert,
// sobald der Stift benutzt wurde). Stand bleibt auf dem Gerät; „Speichern“ legt zusätzlich eine
// Zeichnung an, die mit Nexus abgeglichen wird.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { allPages, claudeExport, newPage, sanitizeSession, sessionElements, sessionHtml, strokeWidth, type HwPage, type HwSession, type HwStroke } from "../core/handwriting.ts";
import { buildPdf } from "../core/pdf.ts";
import { localStore } from "../lib/localStore.ts";
import { createFromContent, patchDoc } from "../lib/docs.ts";
import { emptyContent } from "../core/doc.ts";
import type { RawElement } from "../core/structured.ts";
import { saveFile } from "../lib/platform.ts";

const KEY = "handwriting-v1";
const DPR = Math.min(window.devicePixelRatio || 1, 1.5);

export function Handwriting({ onBack, onOpenDoc }: { onBack: () => void; onOpenDoc: (id: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const S = useRef<HwSession>({ pages: [], cur: null, docId: null });
  const [cur, setCur] = useState<HwPage | null>(null);
  const [count, setCount] = useState(1);
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);
  const geo = useRef({ W: 0, H: 0, left: 0, top: 0 });
  const drawing = useRef<(HwStroke & { pointerId: number }) | null>(null);
  const penSeen = useRef(false);
  const touches = useRef(new Set<number>());
  const persistTimer = useRef<number | undefined>(undefined);

  const persist = () => { void localStore.set(KEY, { pages: S.current.pages, cur: S.current.cur, docId: S.current.docId }).catch(() => setStatus("Gerätespeicher nicht verfügbar.")); };
  const schedulePersist = () => { window.clearTimeout(persistTimer.current); persistTimer.current = window.setTimeout(persist, 1500); };
  const show = () => { setCur(S.current.cur ? { ...S.current.cur } : null); setCount(S.current.pages.length + 1); };

  // ---------- Zeichnen
  const ctx = () => canvasRef.current?.getContext("2d") ?? null;
  const drawSeg = (a: number[], b: number[], pen: boolean, pressure: number) => {
    const c = ctx(); const { W, H } = geo.current;
    if (!c) return;
    c.lineWidth = strokeWidth(pen, pressure) * (W / 800);
    c.beginPath(); c.moveTo(a[0] * W, a[1] * H); c.lineTo(b[0] * W, b[1] * H); c.stroke();
  };
  const drawPage = (c: CanvasRenderingContext2D, page: HwPage | null, w: number, h: number) => {
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    c.lineCap = "round"; c.lineJoin = "round"; c.strokeStyle = "#111"; c.fillStyle = "#111";
    if (!page) return;
    for (const s of page.strokes) {
      const pts = s.pts;
      if (pts.length === 1) { c.beginPath(); c.arc(pts[0][0] * w, pts[0][1] * h, (strokeWidth(s.pen, pts[0][2]) * (w / 800)) / 2, 0, Math.PI * 2); c.fill(); continue; }
      for (let i = 1; i < pts.length; i++) {
        c.lineWidth = strokeWidth(s.pen, pts[i][2]) * (w / 800);
        c.beginPath(); c.moveTo(pts[i - 1][0] * w, pts[i - 1][1] * h); c.lineTo(pts[i][0] * w, pts[i][1] * h); c.stroke();
      }
    }
  };
  const render = () => {
    const c = ctx(); const { W, H } = geo.current;
    if (!c || !W || !H) return;
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawPage(c, S.current.cur, W, H);
  };
  const setup = () => {
    const cv = canvasRef.current; if (!cv) return;
    const r = cv.parentElement!.getBoundingClientRect();
    geo.current = { W: r.width, H: r.height, left: r.left, top: r.top };
    cv.width = Math.round(r.width * DPR); cv.height = Math.round(r.height * DPR);
    render();
  };
  const finishStroke = () => { if (!drawing.current) return; drawing.current = null; schedulePersist(); };

  // ---------- Start: gespeicherten Stand laden
  useEffect(() => {
    let alive = true;
    void localStore.get<unknown>(KEY, null).then((raw) => {
      if (!alive) return;
      S.current = sanitizeSession(raw);
      if (!S.current.cur) S.current.cur = newPage();
      show(); setReady(true); persist();
      requestAnimationFrame(setup);
    }).catch(() => { S.current = { pages: [], cur: newPage(), docId: null }; show(); setReady(true); requestAnimationFrame(setup); });
    const onResize = () => setup();
    window.addEventListener("resize", onResize);
    const flush = () => { if (document.visibilityState === "hidden") persist(); };
    document.addEventListener("visibilitychange", flush);
    return () => { alive = false; window.removeEventListener("resize", onResize); document.removeEventListener("visibilitychange", flush); window.clearTimeout(persistTimer.current); persist(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Eingabe (Pencil hat Vorrang, Handballen-Schutz)
  useEffect(() => {
    const cv = canvasRef.current; if (!cv || !ready) return;
    const norm = (e: PointerEvent): [number, number] => { const g = geo.current; return [(e.clientX - g.left) / g.W, (e.clientY - g.top) / g.H]; };
    const allowTouch = (e: PointerEvent) => {
      if (penSeen.current) return false;
      if (touches.current.size > 1) return false;
      return !((e.width || 0) > 24 || (e.height || 0) > 24);
    };
    const down = (e: PointerEvent) => {
      e.preventDefault();
      const page = S.current.cur; if (!page) return;
      const r = cv.getBoundingClientRect(); geo.current.left = r.left; geo.current.top = r.top;
      if (e.pointerType === "touch") {
        touches.current.add(e.pointerId);
        if (!allowTouch(e)) {
          // zweite Berührung während eines Finger-Strichs: Strich verwerfen
          if (drawing.current && !drawing.current.pen) { page.strokes.pop(); drawing.current = null; render(); }
          return;
        }
      }
      if (e.pointerType === "pen") {
        penSeen.current = true;
        if (drawing.current && !drawing.current.pen) { page.strokes.pop(); drawing.current = null; render(); }
      }
      if (drawing.current) finishStroke();
      if (!page.aspect) page.aspect = Math.round((geo.current.W / geo.current.H) * 1000) / 1000;
      const p = norm(e);
      const st = { pointerId: e.pointerId, pen: e.pointerType === "pen", pts: [[p[0], p[1], e.pressure] as [number, number, number]] };
      drawing.current = st;
      page.strokes.push(st);
      drawSeg(st.pts[0], st.pts[0], st.pen, e.pressure);
      try { cv.setPointerCapture(e.pointerId); } catch { /* egal */ }
    };
    const move = (e: PointerEvent) => {
      const d = drawing.current;
      if (!d || e.pointerId !== d.pointerId) return;
      e.preventDefault();
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of evs.length ? evs : [e]) {
        const p = norm(ev);
        const last = d.pts[d.pts.length - 1];
        d.pts.push([p[0], p[1], ev.pressure]);
        drawSeg(last, d.pts[d.pts.length - 1], d.pen, ev.pressure);
      }
    };
    const end = (e: PointerEvent) => {
      if (e.pointerType === "touch") touches.current.delete(e.pointerId);
      const d = drawing.current;
      if (!d || e.pointerId !== d.pointerId) return;
      try { cv.releasePointerCapture(e.pointerId); } catch { /* egal */ }
      finishStroke();
      // pointerId gehört nicht in die gespeicherten Daten
      delete (d as Partial<typeof d>).pointerId;
    };
    const ctxMenu = (e: Event) => e.preventDefault();
    cv.addEventListener("pointerdown", down);
    cv.addEventListener("pointermove", move);
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("contextmenu", ctxMenu);
    return () => { cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", end); cv.removeEventListener("pointercancel", end); cv.removeEventListener("contextmenu", ctxMenu); };
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Knöpfe
  const nextPage = () => {
    finishStroke();
    if (S.current.cur && S.current.cur.strokes.length) S.current.pages.push(S.current.cur);
    S.current.cur = newPage();
    show(); render(); persist();
  };
  const undo = () => { const p = S.current.cur; if (!p || !p.strokes.length) return; finishStroke(); p.strokes.pop(); render(); schedulePersist(); };
  const clear = () => { const p = S.current.cur; if (!p) return; finishStroke(); p.strokes = []; render(); schedulePersist(); };

  const save = async () => {
    finishStroke(); persist();
    const pages = allPages(S.current);
    if (!pages.length) { setStatus("Lokal gespeichert. Noch nichts geschrieben."); return; }
    try {
      const content = { ...emptyContent(), elements: sessionElements(S.current) as unknown as RawElement[] };
      const count = content.elements.filter((e) => e.type === "freedraw").length;
      const existing = S.current.docId ? await localStore.getDoc(S.current.docId) : undefined;
      if (existing && !existing.deletedAt) {
        await patchDoc(existing.id, { content: { ...existing.content, elements: content.elements }, elementCount: count, thumb: null }, "content");
      } else {
        const d = await createFromContent(`Schreibprobe ${new Date().toLocaleDateString("de-DE")}`, content);
        S.current.docId = d.id;
        persist();
      }
      setStatus(`Gespeichert: ${pages.length} ${pages.length === 1 ? "Seite" : "Seiten"} (Gerät + Zeichnung „Schreibprobe“).`);
    } catch (e) {
      setStatus(`Speichern fehlgeschlagen, lokal gesichert. ${e instanceof Error ? e.message : ""}`);
    }
  };

  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
  const pageCanvas = (p: HwPage, scale = 2, header = false) => {
    const { W, H } = geo.current;
    const aspect = p.aspect && p.aspect > 0 ? p.aspect : W / H;
    const w = Math.max(400, W || 800), h = w / aspect, top = header ? 44 : 0;
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round((h + top) * scale);
    const x = c.getContext("2d")!;
    x.scale(scale, scale);
    x.fillStyle = "#fff"; x.fillRect(0, 0, w, h + top);
    if (header) { x.fillStyle = "#555"; x.font = "16px sans-serif"; x.fillText(`${p.type}: ${p.text}`, 16, 28); x.translate(0, top); }
    drawPage(x, p, w, h);
    return c;
  };
  const blobOf = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Bild konnte nicht erzeugt werden"))), type, q));
  const done = (ok: boolean, name: string) => setStatus(ok ? `Gespeichert: ${name}` : "Export abgebrochen.");

  const exPng = async () => {
    const p = S.current.cur; if (!p) return; finishStroke();
    const name = `schreibprobe_seite_${stamp()}.png`;
    try { done(await saveFile(name, await blobOf(pageCanvas(p), "image/png"), "image/png"), name); } catch { setStatus("Export nicht möglich."); }
  };
  const exHtml = async () => {
    finishStroke();
    const list = allPages(S.current);
    if (!list.length) { setStatus("Keine Seiten."); return; }
    const imgs = list.map((p) => pageCanvas(p, 1.5).toDataURL("image/png"));
    const name = `schreibprobe_${stamp()}.html`;
    try { done(await saveFile(name, sessionHtml(S.current, imgs), "text/html"), name); } catch { setStatus("Export nicht möglich."); }
  };
  const exPdf = async () => {
    finishStroke();
    const list = allPages(S.current);
    if (!list.length) { setStatus("Keine Seiten."); return; }
    try {
      const pages = [];
      for (const p of list) {
        const c = pageCanvas(p, 2, true);
        pages.push({ jpeg: new Uint8Array(await (await blobOf(c, "image/jpeg", 0.9)).arrayBuffer()), width: c.width, height: c.height });
      }
      const name = `schreibprobe_${stamp()}.pdf`;
      done(await saveFile(name, new Blob([buildPdf(pages, { title: "Schreibprobe", maxPt: 842 }) as BlobPart], { type: "application/pdf" }), "application/pdf"), name);
    } catch { setStatus("PDF konnte nicht erstellt werden."); }
  };
  const exClaude = async () => {
    finishStroke();
    if (!allPages(S.current).length) { setStatus("Keine Seiten."); return; }
    const name = `schreibprobe_fuer_claude_${stamp()}.json`;
    try { done(await saveFile(name, JSON.stringify(claudeExport(S.current), null, 1), "application/json"), name); } catch { setStatus("Export nicht möglich."); }
  };

  return (
    <div className="ds-hw">
      <header className="ds-hw-top">
        <button type="button" className="ds-hw-back" onClick={() => { finishStroke(); persist(); onBack(); }} aria-label="Zur Übersicht"><ArrowLeft size={18} /></button>
        <div className="ds-hw-meta">
          <div className="ds-hw-type" data-testid="hw-type">{cur?.type ?? ""}</div>
          <div className="ds-hw-prompt" data-testid="hw-prompt">{cur?.text ?? "…"}</div>
        </div>
        <div className="ds-hw-count">Seite {count}</div>
      </header>
      <div className="ds-hw-pad"><canvas ref={canvasRef} aria-label="Schreibfläche" /></div>
      <div className="ds-hw-help">Mit dem Pencil schreiben. Hand und Finger werden ignoriert, sobald der Pencil benutzt wurde.</div>
      <div className="ds-hw-bar">
        <button type="button" onClick={nextPage}>Neue Aufgabe</button>
        <button type="button" onClick={undo}>Rückgängig</button>
        <button type="button" onClick={clear}>Seite leeren</button>
        <button type="button" className="is-primary" onClick={() => void save()}>Speichern</button>
        <button type="button" onClick={() => void exPdf()}>PDF</button>
        <button type="button" onClick={() => void exHtml()}>HTML</button>
        <button type="button" onClick={() => void exPng()}>PNG</button>
        <button type="button" onClick={() => void exClaude()} title="Aufgaben und Striche als Daten, damit Claude deine Schrift kennenlernt">Für Claude</button>
        {S.current.docId ? <button type="button" onClick={() => { finishStroke(); persist(); onOpenDoc(S.current.docId!); }}>Als Zeichnung öffnen</button> : null}
        <span className="ds-hw-status" role="status">{status}</span>
      </div>
    </div>
  );
}
