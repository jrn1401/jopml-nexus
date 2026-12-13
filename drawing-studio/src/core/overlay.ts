// Overlay-Baukasten: dunkle Anzeige-Bausteine (Status, Ring, Balken, Hinweise, Prozesse, Knöpfe)
// im Stil der Nexus-Statusanzeigen. Daraus entstehen die Overlay-Komponenten und -Vorlagen.
// Alles sind normale Formen und Texte – Farben, Texte und Größen lassen sich frei ändern.
import type { DiagramElement, DiagramStyle } from "./structured.ts";

export const OV = {
  bg: "#0d0e11", card: "#17181d", line: "#262830", row: "#1d1f25", btn: "#1f2128", track: "#23252c",
  text: "#ecebe7", muted: "#9a9890", faint: "#6c6a64",
  acc: "#e2a65b", accDark: "#c98c42", ok: "#6cc28a", warn: "#e2a65b", bad: "#e0675f", work: "#79a8ff", idle: "#7d8090",
};

export type Part = Omit<DiagramElement, "id">;
export type Status = "arbeitet" | "wartet" | "fertig" | "bereit" | "offline";
const STATUS: Record<Status, { label: string; color: string; bg: string }> = {
  arbeitet: { label: "Arbeitet", color: OV.work, bg: "#1e2a44" },
  wartet: { label: "Wartet", color: OV.warn, bg: "#3a2c17" },
  fertig: { label: "Fertig", color: OV.ok, bg: "#1c3326" },
  bereit: { label: "Bereit", color: OV.idle, bg: "#2a2c34" },
  offline: { label: "Offline", color: OV.bad, bg: "#3a1d1c" },
};

const box = (x: number, y: number, width: number, height: number, style: DiagramStyle, label?: string, rounded = true): Part =>
  ({ type: rounded ? "rounded-rectangle" : "rectangle", x, y, width, height, style: { strokeWidth: 1, ...style }, ...(label !== undefined ? { label } : {}) });
export const tx = (label: string, x: number, y: number, fontSize = 16, color: string = OV.text, fontFamily?: string): Part =>
  ({ type: "text", label, x, y, style: { stroke: color, fontSize, ...(fontFamily ? { fontFamily } : {}) } });
const dot = (x: number, y: number, size: number, color: string): Part => ({ type: "circle", x, y, width: size, height: size, style: { stroke: color, fill: color, strokeWidth: 1 } });

/** Bogen von 12 Uhr im Uhrzeigersinn über `pct` Prozent, als Linie mit Punkten */
function arc(cx: number, cy: number, r: number, pct: number, color: string, width: number): Part | null {
  const p = Math.max(0, Math.min(100, pct));
  if (p <= 0) return null;
  const steps = Math.max(2, Math.round(p / 2.5));
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (2 * Math.PI * p * i) / (100 * steps);
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  const [x0, y0] = pts[0];
  return { type: "line", x: x0, y: y0, path: pts.map(([px, py]) => [Math.round((px - x0) * 10) / 10, Math.round((py - y0) * 10) / 10]), style: { stroke: color, strokeWidth: width } };
}

// ---------------------------------------------------------------- Bausteine

export const background = (x: number, y: number, w = 1280, h = 720): Part[] => [box(x, y, w, h, { stroke: OV.bg, fill: OV.bg }, undefined, false)];

export function card(x: number, y: number, w: number, h: number, title?: string, small?: string): Part[] {
  return [
    box(x, y, w, h, { stroke: OV.line, fill: OV.card }),
    ...(title ? [tx(title.toUpperCase(), x + 18, y + 16, 13, OV.muted)] : []),
    ...(small ? [tx(small, x + w - 18 - small.length * 7, y + 16, 13, OV.faint)] : []),
  ];
}

export function status(x: number, y: number, s: Status = "arbeitet", sub = "creator-suite · Opus", task = "Statusanzeige bauen und testen", tool = "Bash: npm test"): Part[] {
  const st = STATUS[s];
  return [dot(x, y + 6, 22, st.color), tx(st.label, x + 34, y, 30), tx(sub, x, y + 46, 15, OV.muted), tx(task, x, y + 74, 17), tx(tool, x, y + 104, 14, s === "wartet" ? OV.warn : OV.work, "Cascadia")];
}

export function ring(x: number, y: number, size = 120, pct = 34, caption = "genutzt (5 h)", color: string = OV.acc): Part[] {
  const r = size / 2 - 8;
  const a = arc(x + size / 2, y + size / 2, r, pct, pct >= 85 ? OV.bad : color, 12);
  return [
    { type: "circle", x: x + 8, y: y + 8, width: r * 2, height: r * 2, style: { stroke: OV.track, strokeWidth: 12 } },
    ...(a ? [a] : []),
    tx(`${pct}%`, x + size / 2 - (String(pct).length + 1) * 8, y + size / 2 - 16, 26),
    ...(caption ? [tx(caption, x + size + 18, y + size / 2 - 10, 16, OV.muted)] : []),
  ];
}

export function progress(x: number, y: number, w = 600, pct = 57, text = "4/7 Schritte · Web-Anzeige bauen"): Part[] {
  const fillW = Math.max(0, Math.round(((w) * Math.min(100, pct)) / 100));
  return [
    tx(text, x, y, 15, OV.muted),
    tx(`${pct} %`, x + w - 70, y - 6, 24, OV.acc),
    box(x, y + 30, w, 24, { stroke: OV.line, fill: OV.track }),
    ...(fillW > 12 ? [box(x, y + 30, fillW, 24, { stroke: OV.accDark, fill: OV.acc })] : []),
  ];
}

export function meter(x: number, y: number, w = 300, label = "7 Tage", pct = 18, hint = "neu in 3 Tagen"): Part[] {
  const fillW = Math.max(4, Math.round((w * Math.min(100, pct)) / 100));
  return [
    tx(label, x, y, 14, OV.muted),
    tx(`${pct} % genutzt`, x + w - 110, y, 14),
    box(x, y + 24, w, 8, { stroke: OV.track, fill: OV.track }, undefined, false),
    box(x, y + 24, fillW, 8, { stroke: pct >= 85 ? OV.bad : OV.acc, fill: pct >= 85 ? OV.bad : OV.acc }, undefined, false),
    ...(hint ? [tx(hint, x, y + 38, 12, OV.faint)] : []),
  ];
}

export function note(x: number, y: number, w = 380, time = "12:41", message = "jopml-nexus: Freigabe für Bash nötig", kind: "warn" | "info" | "error" = "warn"): Part[] {
  const c = kind === "warn" ? OV.warn : kind === "info" ? OV.ok : OV.bad;
  const bg = kind === "warn" ? "#2a2218" : OV.row;
  return [box(x, y, w, 54, { stroke: bg, fill: bg }), box(x, y, 6, 54, { stroke: c, fill: c }, undefined, false), tx(time, x + 18, y + 18, 13, OV.faint), tx(message, x + 70, y + 16, 15)];
}

export function badge(x: number, y: number, s: Status = "arbeitet"): Part[] {
  const st = STATUS[s];
  return [box(x, y, 92, 26, { stroke: st.bg, fill: st.bg, fontSize: 13, color: st.color }, st.label)];
}

export function proc(x: number, y: number, w = 400, name = "creator-suite", s: Status = "arbeitet", line = "Bash: npm test · 4/7 Schritte", pct = 57): Part[] {
  return [
    box(x, y, w, 92, { stroke: OV.row, fill: OV.row }),
    tx(name, x + 16, y + 12, 17),
    ...badge(x + w - 108, y + 12, s),
    tx(line, x + 16, y + 44, 14, OV.muted),
    box(x + 16, y + 72, w - 32, 6, { stroke: "#2a2c34", fill: "#2a2c34" }, undefined, false),
    box(x + 16, y + 72, Math.max(4, Math.round(((w - 32) * pct) / 100)), 6, { stroke: OV.acc, fill: OV.acc }, undefined, false),
  ];
}

export const roundButton = (x: number, y: number, label = "→", size = 64): Part[] =>
  [{ type: "circle", label, x, y, width: size, height: size, style: { stroke: OV.line, fill: OV.btn, fontSize: 26, color: OV.text, strokeWidth: 1 } }];

export const powerSwitch = (x: number, y: number): Part[] => [
  box(x, y, 64, 150, { stroke: OV.line, fill: OV.btn }),
  box(x, y, 64, 75, { stroke: OV.acc, fill: OV.acc, fontSize: 16, color: "#1a1408" }, "an"),
  box(x, y + 75, 64, 75, { stroke: OV.btn, fill: OV.btn, fontSize: 16, color: OV.muted }, "aus"),
];

export function kpi(x: number, y: number, w = 240, label = "Umsatz", value = "12.480 €", delta = "+8 % zum Vormonat"): Part[] {
  return [...card(x, y, w, 120, label), tx(value, x + 18, y + 44, 32), tx(delta, x + 18, y + 88, 14, delta.startsWith("-") ? OV.bad : OV.ok)];
}

export function dots(x: number, y: number, count = 4, active = 1): Part[] {
  return Array.from({ length: count }, (_, i) => dot(x + i * 20, y, 11, i === active ? OV.acc : "#2f323b"));
}

export function header(x: number, y: number, w = 1240, title = "Projekt Sommerfest", sub = "Stand 13.12. · 68 % erledigt", s: Status = "arbeitet"): Part[] {
  return [box(x, y, w, 76, { stroke: OV.line, fill: OV.card }), dot(x + 22, y + 28, 20, STATUS[s].color), tx(title, x + 56, y + 14, 28), tx(sub, x + 56, y + 50, 14, OV.muted), ...badge(x + w - 112, y + 25, s)];
}

/** Elemente mit fortlaufenden IDs versehen (für Vorlagen) */
export function withIds(prefix: string, parts: Part[]): DiagramElement[] {
  return parts.map((p, i) => ({ ...p, id: `${prefix}${i}` }) as DiagramElement);
}

// ---------------------------------------------------------------- ganze Overlays

export function statusDisplay(): Part[] {
  const P = 20, G = 16, c1 = 300, c2 = 420, c3 = 400, c4 = 96, rowTop = 200, rowMid = 316, rowBar = 120;
  const x1 = P, x2 = x1 + c1 + G, x3 = x2 + c2 + G, x4 = x3 + c3 + G;
  const W = x4 + c4 + P, H = P + rowTop + G + rowMid + G + rowBar + P;
  const yMid = P + rowTop + G, yBar = yMid + rowMid + G;
  return [
    ...background(0, 0, W, H),
    ...card(x1, P, c1, rowTop, "Status", "gerade eben"), ...status(x1 + 18, P + 50),
    ...card(x2, P, c2, rowTop, "Ausgewähltes Projekt", "2 / 4"), tx("creator-suite", x2 + 18, P + 62, 30), tx("3 Sitzungen · 1 arbeitet · 1 wartet", x2 + 18, P + 108, 15, OV.muted), ...dots(x2 + 18, P + 146),
    ...card(x1, yMid, c1, rowMid, "Kontingent"), ...ring(x1 + 18, yMid + 46, 110, 34, ""), tx("34 %", x1 + 150, yMid + 70, 26), tx("genutzt (5 h)", x1 + 150, yMid + 106, 14, OV.muted),
    ...meter(x1 + 18, yMid + 180, c1 - 36, "5 Stunden", 34, "neu in 2 h 12 min"), ...meter(x1 + 18, yMid + 244, c1 - 36, "7 Tage", 18, ""),
    ...card(x2, yMid, c2, rowMid, "Hinweise", "1 wartet"), ...note(x2 + 18, yMid + 48, c2 - 36, "12:41", "jopml-nexus: Freigabe nötig", "warn"),
    ...note(x2 + 18, yMid + 112, c2 - 36, "12:18", "homelab-kit fertig nach 18 min", "info"), ...note(x2 + 18, yMid + 176, c2 - 36, "11:42", "creator-suite: Tests repariert", "info"),
    ...card(x3, P, c3, rowTop + G + rowMid, "Laufende Prozesse", "1 aktiv · 3 gesamt"),
    ...proc(x3 + 18, P + 48, c3 - 36, "creator-suite", "arbeitet", "Bash: npm test · 4/7 Schritte", 57),
    ...proc(x3 + 18, P + 156, c3 - 36, "jopml-nexus", "wartet", "Migration prüfen · 4/5 Schritte", 80),
    ...proc(x3 + 18, P + 264, c3 - 36, "homelab-kit", "fertig", "Bootstrap für Pi · 6/6 Schritte", 100),
    ...card(x4, P, c4, H - 2 * P), ...roundButton(x4 + 16, P + 24), ...powerSwitch(x4 + 16, P + (H - 2 * P) / 2 - 75), ...roundButton(x4 + 16, H - P - 88, "←"),
    ...card(x1, yBar, x4 - G - x1, rowBar), ...progress(x1 + 22, yBar + 22, x4 - G - x1 - 44, 57, "4/7 Schritte · Web-Anzeige nach Skizze bauen"),
  ];
}

export function projectOverlay(): Part[] {
  const W = 1280, H = 720, P = 20, G = 16;
  const colW = (W - 2 * P - 2 * G) / 3;
  const x1 = P, x2 = P + colW + G, x3 = P + 2 * (colW + G), y = P + 76 + G, h = H - y - P - 120 - G;
  return [
    ...background(0, 0, W, H),
    ...header(P, P, W - 2 * P),
    ...card(x1, y, colW, h, "Fortschritt"), ...ring(x1 + 22, y + 52, 130, 68, "", OV.ok), tx("68 %", x1 + 172, y + 84, 30), tx("17 von 25 Aufgaben", x1 + 172, y + 124, 14, OV.muted),
    ...meter(x1 + 22, y + 210, colW - 44, "Planung", 100, ""), ...meter(x1 + 22, y + 262, colW - 44, "Umsetzung", 64, ""), ...meter(x1 + 22, y + 314, colW - 44, "Test", 20, ""),
    ...card(x2, y, colW, h, "Aufgaben", "3 offen"),
    ...proc(x2 + 18, y + 48, colW - 36, "Bühne aufbauen", "arbeitet", "Team Technik · bis Fr", 60),
    ...proc(x2 + 18, y + 152, colW - 36, "Getränke bestellen", "wartet", "wartet auf Angebot", 30),
    ...proc(x2 + 18, y + 256, colW - 36, "Plakate drucken", "fertig", "erledigt am 10.12.", 100),
    ...card(x3, y, colW, h, "Termine & Budget"),
    ...note(x3 + 18, y + 48, colW - 36, "14.06.", "Aufbau ab 10:00 Uhr", "info"), ...note(x3 + 18, y + 112, colW - 36, "15.06.", "Sommerfest 16–23 Uhr", "warn"),
    ...kpi(x3 + 18, y + 190, colW - 36, "Budget", "2.140 €", "-260 € übrig"),
    ...card(P, H - P - 120, W - 2 * P, 120), ...progress(P + 22, H - P - 98, W - 2 * P - 44, 68, "Gesamtfortschritt · nächster Meilenstein: Aufbau"),
  ];
}

export function appOverlay(): Part[] {
  const W = 390, H = 844, P = 18;
  return [
    box(0, 0, W, H, { stroke: "#343a40", fill: OV.bg, strokeWidth: 2 }),
    box(W / 2 - 40, 12, 80, 10, { stroke: "#343a40", fill: "#343a40" }),
    tx("9:41", P + 6, 34, 14, OV.muted), tx("Nexus", W - P - 58, 34, 14, OV.acc),
    tx("Guten Abend", P, 74, 26), tx("2 Projekte laufen", P, 112, 15, OV.muted),
    ...card(P, 150, W - 2 * P, 190, "Heute"), ...ring(P + 18, 194, 120, 72, ""), tx("72 %", P + 160, 226, 28), tx("erledigt", P + 160, 266, 14, OV.muted),
    ...status(P + 4, 362, "wartet", "jopml-nexus", "Migration prüfen", "Freigabe nötig"),
    ...proc(P, 500, W - 2 * P, "creator-suite", "arbeitet", "4/7 Schritte", 57),
    ...proc(P, 604, W - 2 * P, "homelab-kit", "fertig", "6/6 Schritte", 100),
    box(P, H - 96, W - 2 * P, 70, { stroke: OV.line, fill: OV.card }),
    ...roundButton(P + 26, H - 89, "←", 56), ...roundButton(W / 2 - 28, H - 89, "●", 56), ...roundButton(W - P - 82, H - 89, "→", 56),
  ];
}
