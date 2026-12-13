// Komponentenbibliothek: kleine, fertige Bausteine (UI, Architektur, Ablauf), die als normale,
// voll bearbeitbare Elemente eingefügt werden. Mehrteilige Bausteine sind gruppiert; jede Einfügung
// bekommt neue Gruppen-IDs, damit zwei eingefügte Bausteine nicht versehentlich eine Gruppe bilden.
import type { DiagramElement, DiagramStyle, NexusDiagram } from "./structured.ts";
import * as ov from "./overlay.ts";

export type ComponentCategory = "Oberfläche" | "Overlay" | "Architektur" | "Ablauf";

export interface LibraryComponent {
  id: string;
  name: string;
  category: ComponentCategory;
  build: () => Partial<NexusDiagram> & { elements: DiagramElement[] };
}

const LINE: DiagramStyle = { stroke: "#495057" };
const SOFT: DiagramStyle = { stroke: "#495057", fill: "#f1f3f5" };
const MUTED: DiagramStyle = { stroke: "#868e96", fill: "#e9ecef" };
const ACCENT: DiagramStyle = { stroke: "#9c5b1f", fill: "#ffd8a8" };
const GREEN: DiagramStyle = { stroke: "#2b8a3e", fill: "#d3f9d8" };
const RED: DiagramStyle = { stroke: "#c92a2a", fill: "#ffe3e3" };
const VIOLET: DiagramStyle = { stroke: "#5f3dc4", fill: "#e5dbff" };

/** Baut die Elemente eines Bausteins mit frischen IDs und (bei mehreren Teilen) einer gemeinsamen Gruppe. */
function piece(parts: Omit<DiagramElement, "id">[]): () => { elements: DiagramElement[] } {
  return () => {
    const tag = Math.random().toString(36).slice(2, 10);
    const group = parts.length > 1 ? [`cmp-${tag}`] : undefined;
    return { elements: parts.map((p, i) => ({ ...p, id: `cmp-${tag}-${i}`, ...(group ? { groups: group } : {}), style: p.style ? { ...p.style } : undefined })), connections: [] };
  };
}

const r = (label: string, x: number, y: number, width: number, height: number, style: DiagramStyle = SOFT, type: DiagramElement["type"] = "rectangle"): Omit<DiagramElement, "id"> =>
  ({ type, label, x, y, width, height, style });
const t = (label: string, x: number, y: number, fontSize = 16, stroke = "#1e1e1e"): Omit<DiagramElement, "id"> =>
  ({ type: "text", label, x, y, style: { fontSize, stroke } });

export const COMPONENTS: LibraryComponent[] = [
  // ---------------------------------------------------------------- Oberfläche
  { id: "button", name: "Button", category: "Oberfläche", build: piece([r("Button", 0, 0, 140, 44, ACCENT, "rounded-rectangle")]) },
  { id: "button-secondary", name: "Button (zweitrangig)", category: "Oberfläche", build: piece([r("Abbrechen", 0, 0, 140, 44, LINE, "rounded-rectangle")]) },
  { id: "input", name: "Eingabefeld", category: "Oberfläche", build: piece([t("Bezeichnung", 0, 0, 14, "#495057"), r("Platzhalter …", 0, 24, 280, 44, { stroke: "#868e96", fontSize: 14 }, "rounded-rectangle")]) },
  { id: "checkbox", name: "Checkbox", category: "Oberfläche", build: piece([r("", 0, 0, 22, 22, LINE, "rounded-rectangle"), t("Option auswählen", 34, 1, 16)]) },
  { id: "toggle", name: "Schalter", category: "Oberfläche", build: piece([r("", 0, 0, 52, 28, ACCENT, "rounded-rectangle"), { type: "circle", x: 27, y: 3, width: 22, height: 22, style: { stroke: "#9c5b1f", fill: "#ffffff" } }, t("Einstellung", 64, 3, 16)]) },
  { id: "card", name: "Karte", category: "Oberfläche", build: piece([r("", 0, 0, 300, 200, { stroke: "#ced4da", fill: "#ffffff" }, "rounded-rectangle"), r("Bild", 16, 16, 268, 96, MUTED), t("Titel der Karte", 16, 126, 20), t("Kurze Beschreibung", 16, 160, 14, "#495057")]) },
  { id: "navbar", name: "Navigationsleiste", category: "Oberfläche", build: piece([r("", 0, 0, 900, 60, MUTED), r("Logo", 16, 10, 110, 40, SOFT), t("Start     Funktionen     Preise     Kontakt", 330, 18, 16, "#343a40"), r("Anmelden", 770, 10, 114, 40, ACCENT, "rounded-rectangle")]) },
  { id: "tabs", name: "Tabs", category: "Oberfläche", build: piece([r("Übersicht", 0, 0, 130, 40, ACCENT), r("Details", 130, 0, 130, 40, LINE), r("Verlauf", 260, 0, 130, 40, LINE)]) },
  { id: "modal", name: "Dialog", category: "Oberfläche", build: piece([r("", 0, 0, 420, 240, { stroke: "#495057", fill: "#ffffff" }, "rounded-rectangle"), t("Dialogtitel", 24, 22, 22), t("Möchtest du die Änderungen speichern?", 24, 70, 16, "#495057"), r("Abbrechen", 150, 172, 120, 44, LINE, "rounded-rectangle"), r("Speichern", 282, 172, 120, 44, ACCENT, "rounded-rectangle")]) },
  { id: "table", name: "Tabelle", category: "Oberfläche", build: piece([r("Name            Status            Datum", 0, 0, 480, 44, MUTED), r("Eintrag 1        aktiv              12.12.", 0, 44, 480, 44, LINE), r("Eintrag 2        offen              13.12.", 0, 88, 480, 44, LINE), r("Eintrag 3        erledigt          14.12.", 0, 132, 480, 44, LINE)]) },
  { id: "avatar", name: "Profil", category: "Oberfläche", build: piece([{ type: "circle", label: "JN", x: 0, y: 0, width: 56, height: 56, style: VIOLET }, t("Name Nachname", 70, 6, 18), t("Rolle", 70, 32, 14, "#495057")]) },
  { id: "kpi", name: "Kennzahl", category: "Oberfläche", build: piece([r("", 0, 0, 220, 110, { stroke: "#ced4da", fill: "#ffffff" }, "rounded-rectangle"), t("Umsatz", 16, 14, 14, "#495057"), t("12.480 €", 16, 40, 30), t("+8 % zum Vormonat", 16, 80, 13, "#2b8a3e")]) },
  { id: "phone", name: "Handy-Rahmen", category: "Oberfläche", build: piece([r("", 0, 0, 300, 600, { stroke: "#343a40", fill: "#ffffff", strokeWidth: 2 }, "rounded-rectangle"), r("", 120, 14, 60, 8, { stroke: "#343a40", fill: "#343a40" }, "rounded-rectangle")]) },
  { id: "browser", name: "Browser-Fenster", category: "Oberfläche", build: piece([r("", 0, 0, 800, 500, { stroke: "#495057", fill: "#ffffff" }), r("", 0, 0, 800, 40, MUTED), { type: "circle", x: 14, y: 13, width: 14, height: 14, style: RED }, { type: "circle", x: 36, y: 13, width: 14, height: 14, style: { stroke: "#e67700", fill: "#ffec99" } }, { type: "circle", x: 58, y: 13, width: 14, height: 14, style: GREEN }, r("https://", 100, 8, 560, 24, { stroke: "#adb5bd", fill: "#ffffff", fontSize: 13 }, "rounded-rectangle")]) },

  // ---------------------------------------------------------------- Overlay (dunkle Anzeige-Bausteine)
  { id: "ov-surface", name: "Overlay-Fläche 16:9", category: "Overlay", build: piece(ov.background(0, 0, 1280, 720)) },
  { id: "ov-card", name: "Karte (dunkel)", category: "Overlay", build: piece(ov.card(0, 0, 360, 220, "Titel", "Zusatz")) },
  { id: "ov-status", name: "Status", category: "Overlay", build: piece([...ov.card(0, 0, 320, 180, "Status", "gerade eben"), ...ov.status(18, 48)]) },
  { id: "ov-ring", name: "Fortschrittsring", category: "Overlay", build: piece([...ov.card(0, 0, 330, 170, "Kontingent"), ...ov.ring(18, 42, 110, 34)]) },
  { id: "ov-progress", name: "Fortschrittsbalken", category: "Overlay", build: piece([...ov.card(0, 0, 660, 110), ...ov.progress(22, 22, 616)]) },
  { id: "ov-meter", name: "Messleiste", category: "Overlay", build: piece([...ov.card(0, 0, 340, 90), ...ov.meter(20, 18, 300)]) },
  { id: "ov-note", name: "Hinweis", category: "Overlay", build: piece(ov.note(0, 0)) },
  { id: "ov-proc", name: "Prozess-Zeile", category: "Overlay", build: piece(ov.proc(0, 0)) },
  { id: "ov-badges", name: "Status-Badges", category: "Overlay", build: piece([...ov.badge(0, 0, "arbeitet"), ...ov.badge(102, 0, "wartet"), ...ov.badge(204, 0, "fertig"), ...ov.badge(306, 0, "offline")]) },
  { id: "ov-kpi", name: "Kennzahl (dunkel)", category: "Overlay", build: piece(ov.kpi(0, 0)) },
  { id: "ov-header", name: "Projekt-Kopfzeile", category: "Overlay", build: piece(ov.header(0, 0, 900)) },
  { id: "ov-nav", name: "Runder Knopf", category: "Overlay", build: piece(ov.roundButton(0, 0)) },
  { id: "ov-power", name: "An/Aus-Schalter", category: "Overlay", build: piece(ov.powerSwitch(0, 0)) },
  { id: "ov-dots", name: "Seiten-Punkte", category: "Overlay", build: piece(ov.dots(0, 0, 5, 1)) },

  // ---------------------------------------------------------------- Architektur
  { id: "server", name: "Server / Dienst", category: "Architektur", build: piece([r("Server", 0, 0, 180, 80, SOFT, "rounded-rectangle")]) },
  { id: "database", name: "Datenbank", category: "Architektur", build: piece([r("Datenbank", 0, 16, 160, 100, GREEN), { type: "ellipse", x: 0, y: 0, width: 160, height: 32, style: GREEN }]) },
  { id: "user", name: "Nutzer", category: "Architektur", build: piece([{ type: "circle", x: 30, y: 0, width: 40, height: 40, style: VIOLET }, r("", 10, 46, 80, 50, VIOLET, "rounded-rectangle"), t("Nutzer", 22, 104, 16)]) },
  { id: "cloud", name: "Cloud / Extern", category: "Architektur", build: piece([{ type: "ellipse", label: "Cloud", x: 0, y: 0, width: 200, height: 110, style: { stroke: "#1971c2", fill: "#e7f5ff", strokeStyle: "dashed" } }]) },
  { id: "queue", name: "Warteschlange", category: "Architektur", build: piece([r("", 0, 0, 220, 60, ACCENT), r("", 10, 10, 40, 40, LINE), r("", 60, 10, 40, 40, LINE), r("", 110, 10, 40, 40, LINE), t("Queue", 160, 18, 16)]) },
  { id: "cache", name: "Cache", category: "Architektur", build: piece([r("Cache", 0, 0, 160, 70, RED, "rounded-rectangle")]) },
  { id: "boundary", name: "Systemgrenze", category: "Architektur", build: piece([r("", 0, 0, 520, 320, { stroke: "#868e96", strokeStyle: "dashed" }), t("System / Netzwerk", 14, 10, 16, "#495057")]) },
  { id: "db-table", name: "Datenbanktabelle", category: "Architektur", build: piece([r("tabelle", 0, 0, 240, 40, ACCENT), r("id  uuid  PK\nname  text\ncreated_at  timestamptz", 0, 40, 240, 96, { stroke: "#9c5b1f", fill: "#ffffff", fontSize: 14, textAlign: "left" })]) },

  // ---------------------------------------------------------------- Ablauf
  { id: "start", name: "Start / Ende", category: "Ablauf", build: piece([{ type: "ellipse", label: "Start", x: 0, y: 0, width: 150, height: 64, style: GREEN }]) },
  { id: "process", name: "Prozessschritt", category: "Ablauf", build: piece([r("Schritt", 0, 0, 180, 72, SOFT, "rounded-rectangle")]) },
  { id: "decision", name: "Entscheidung", category: "Ablauf", build: piece([{ type: "diamond", label: "Bedingung?", x: 0, y: 0, width: 180, height: 110, style: ACCENT }]) },
  { id: "io", name: "Ein-/Ausgabe", category: "Ablauf", build: piece([r("Eingabe", 0, 0, 180, 72, VIOLET)]) },
  { id: "note", name: "Notiz", category: "Ablauf", build: piece([{ type: "sticky-note", label: "Notiz", x: 0, y: 0, width: 200, height: 160 }]) },
  { id: "swimlane", name: "Schwimmbahn", category: "Ablauf", build: piece([r("", 0, 0, 900, 180, { stroke: "#adb5bd" }), r("Rolle", 0, 0, 120, 180, MUTED)]) },
];

export const COMPONENT_CATEGORIES: ComponentCategory[] = ["Oberfläche", "Overlay", "Architektur", "Ablauf"];

export function searchComponents(query: string): LibraryComponent[] {
  const q = query.trim().toLowerCase();
  if (!q) return COMPONENTS;
  return COMPONENTS.filter((c) => c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || c.id.includes(q));
}
