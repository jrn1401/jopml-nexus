// Schreibprobe: zufällige Schreibaufgaben (Buchstaben, Zahlen, Wörter, Sätze), auf die man mit
// Pencil oder Finger antwortet – damit Claude die eigene Handschrift kennenlernt.
// Reine Funktionen ohne DOM (App und Tests). Koordinaten der Striche sind auf 0..1 normiert.

export const PROMPTS: Record<string, string[]> = {
  Buchstaben: [
    "a b c d e f g h i j k l m", "n o p q r s t u v w x y z",
    "A B C D E F G H I J K L M", "N O P Q R S T U V W X Y Z", "ä ö ü ß Ä Ö Ü",
  ],
  Zahlen: ["0 1 2 3 4 5 6 7 8 9", "1.250   3,5   25 %", "17.12.2026   14:30 Uhr", "12 €   7 / 9   42"],
  Wörter: ["Schule", "Klausur", "Stilmittel", "Epoche", "Erörterung", "school", "exam", "knowledge", "beautiful", "weather", "challenge"],
  Sätze: [
    "Der Autor verwendet eine bildhafte Sprache.",
    "She has been studying English for three years.",
    "Die Metapher verdeutlicht die Stimmung.",
    "I have never been to Japan.",
  ],
};

/** Punkt: x, y (0..1), Druck (0..1) */
export type HwPoint = [number, number, number];
export interface HwStroke { pen: boolean; pts: HwPoint[]; }
export interface HwPage { id: string; type: string; text: string; strokes: HwStroke[]; created: string; /** Seitenverhältnis Breite/Höhe der Schreibfläche */ aspect?: number; }
export interface HwSession { pages: HwPage[]; cur: HwPage | null; docId?: string | null; }

export function newPage(rand: () => number = Math.random): HwPage {
  const types = Object.keys(PROMPTS);
  const type = types[Math.floor(rand() * types.length)];
  const list = PROMPTS[type];
  return { id: Date.now().toString(36) + Math.floor(rand() * 1e8).toString(36), type, text: list[Math.floor(rand() * list.length)], strokes: [], created: new Date().toISOString() };
}

/** Strichbreite in Pixeln bei 800 px Breite (wie im Original): Pencil mit Druck, sonst fest */
export function strokeWidth(pen: boolean, pressure: number | undefined): number {
  if (!pen) return 2.2;
  return 1.2 + Math.max(0.05, Math.min(1, pressure || 0.5)) * 2.8;
}

/** Abgeschlossene Seiten + aktuelle Seite (falls beschrieben) */
export function allPages(s: HwSession): HwPage[] {
  return [...s.pages, ...(s.cur && s.cur.strokes.length ? [s.cur] : [])];
}

/** Gespeicherten Stand prüfen (aus IndexedDB) – unbrauchbare Teile werden verworfen. */
export function sanitizeSession(raw: unknown): HwSession {
  const ok = (p: unknown): p is HwPage => !!p && typeof p === "object" && typeof (p as HwPage).text === "string" && Array.isArray((p as HwPage).strokes);
  const r = (raw ?? {}) as Partial<HwSession>;
  const clean = (p: HwPage): HwPage => ({ ...p, strokes: p.strokes.filter((s) => s && Array.isArray(s.pts) && s.pts.length > 0) });
  return {
    pages: Array.isArray(r.pages) ? r.pages.filter(ok).map(clean) : [],
    cur: ok(r.cur) ? clean(r.cur) : null,
    docId: typeof r.docId === "string" ? r.docId : null,
  };
}

/** Daten für Claude: Aufgaben mit den Strichen (normiert), damit die Schrift gelernt/erkannt werden kann. */
export function claudeExport(s: HwSession) {
  const pages = allPages(s);
  return {
    format: "nexus-handschrift",
    version: 1,
    beschreibung: "Handschrift-Proben: zu jeder Aufgabe der vorgegebene Text und die Striche (x, y von 0 bis 1 relativ zur Schreibfläche, p = Stiftdruck). pen=true: Apple Pencil/Stift, sonst Finger/Maus.",
    erstellt: new Date().toISOString(),
    seiten: pages.map((p, i) => ({
      nr: i + 1, art: p.type, text: p.text, seitenverhaeltnis: p.aspect ?? null, erstellt: p.created,
      striche: p.strokes.map((st) => ({ pen: st.pen, punkte: st.pts.map(([x, y, pr]) => [round(x), round(y), round(pr ?? 0.5, 2)]) })),
    })),
  };
}
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

/** Seite als SVG (Vektor), z. B. für HTML-Export und Vorschau */
export function pageSvg(p: HwPage, width = 800): string {
  const aspect = p.aspect && p.aspect > 0 ? p.aspect : 4 / 3;
  const h = Math.round(width / aspect);
  const k = width / 800;
  const out: string[] = [];
  for (const s of p.strokes) {
    if (s.pts.length === 1) {
      const [x, y, pr] = s.pts[0];
      out.push(`<circle cx="${(x * width).toFixed(1)}" cy="${(y * h).toFixed(1)}" r="${((strokeWidth(s.pen, pr) * k) / 2).toFixed(2)}"/>`);
      continue;
    }
    for (let i = 1; i < s.pts.length; i++) {
      const a = s.pts[i - 1], b = s.pts[i];
      out.push(`<line x1="${(a[0] * width).toFixed(1)}" y1="${(a[1] * h).toFixed(1)}" x2="${(b[0] * width).toFixed(1)}" y2="${(b[1] * h).toFixed(1)}" stroke-width="${(strokeWidth(s.pen, b[2]) * k).toFixed(2)}"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${h}" width="${width}" height="${h}"><rect width="100%" height="100%" fill="#fff"/><g stroke="#111" fill="#111" stroke-linecap="round" stroke-linejoin="round">${out.join("")}</g></svg>`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** HTML-Datei mit allen Seiten (wie im Original: Aufgabe über jeder Seite) */
export function sessionHtml(s: HwSession, images?: string[]): string {
  const pages = allPages(s);
  const body = pages.map((p, i) => `<section><p class="t">${esc(p.type)} · Seite ${i + 1}: ${esc(p.text)}</p>${images?.[i] ? `<img src="${images[i]}" alt="">` : pageSvg(p)}</section>`).join("\n");
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Schreibprobe</title><style>body{font-family:sans-serif;margin:24px}section{page-break-after:always;margin-bottom:24px}.t{font-size:14px;color:#555}img,svg{width:100%;height:auto;border:1px solid #ddd}</style></head><body>\n${body}\n</body></html>`;
}

// ---------------------------------------------------------------- als Zeichnung (Excalidraw-Elemente)

const rid = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);
const seed = () => Math.floor(Math.random() * 2 ** 31);
function base(type: string, x: number, y: number, width: number, height: number, extra: Record<string, unknown>) {
  return {
    id: rid(), type, x, y, width, height, angle: 0, strokeColor: "#111111", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
    strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: seed(), version: 1, versionNonce: seed(),
    isDeleted: false, boundElements: null, updated: Date.now(), link: null, locked: false, ...extra,
  };
}

/**
 * Wandelt die Seiten in Zeichnungs-Elemente: je Seite eine Seite (Frame, benannt nach der Aufgabe),
 * die Aufgabe als Text darüber und jeder Strich als Freihand-Strich mit Stiftdruck.
 */
export function sessionElements(s: HwSession, pageWidth = 1000): Record<string, unknown>[] {
  const els: Record<string, unknown>[] = [];
  let y = 0;
  allPages(s).forEach((p, i) => {
    const aspect = p.aspect && p.aspect > 0 ? p.aspect : 4 / 3;
    const w = pageWidth, h = Math.round(pageWidth / aspect);
    const top = y + 64;
    const frame = base("frame", 0, top, w, h, { name: `Seite ${i + 1} · ${p.type}`, strokeColor: "#bbb" });
    els.push(base("text", 0, y, Math.min(w, p.text.length * 14 + 20), 30, {
      text: p.text, originalText: p.text, fontSize: 24, fontFamily: 6, textAlign: "left",
      verticalAlign: "top", containerId: null, autoResize: true, lineHeight: 1.25, strokeColor: "#555555",
    }));
    els.push(frame);
    for (const st of p.strokes) {
      const pts = st.pts.map(([px, py]) => [px * w, py * h + top] as [number, number]);
      const minX = Math.min(...pts.map((q) => q[0])), minY = Math.min(...pts.map((q) => q[1]));
      const maxX = Math.max(...pts.map((q) => q[0])), maxY = Math.max(...pts.map((q) => q[1]));
      const rel = pts.length === 1 ? [[0, 0], [0.5, 0.5]] : pts.map(([px, py]) => [round(px - minX, 2), round(py - minY, 2)]);
      els.push(base("freedraw", minX, minY, Math.max(1, maxX - minX), Math.max(1, maxY - minY), {
        frameId: frame.id, points: rel, pressures: st.pen ? (st.pts.length === 1 ? [st.pts[0][2] || 0.5, st.pts[0][2] || 0.5] : st.pts.map((q) => round(q[2] || 0.5, 3))) : [], simulatePressure: !st.pen,
        strokeWidth: 1, lastCommittedPoint: null,
      }));
    }
    y = top + h + 80;
  });
  return els;
}
