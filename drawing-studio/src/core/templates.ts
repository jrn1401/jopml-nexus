// Vorlagenbibliothek. Jede Vorlage ist ein nexus-diagram (strukturiert) und wird beim Einfügen
// in normale, voll bearbeitbare Excalidraw-Elemente umgewandelt.
import { appOverlay, projectOverlay, statusDisplay, withIds } from "./overlay.ts";
import { mindMapFromOutline, mindMapToDiagram } from "./mindmap.ts";
import type { DiagramConnection, DiagramElement, DiagramStyle, NexusDiagram } from "./structured.ts";
import { parseDsl } from "./dsl.ts";

export interface Template {
  id: string;
  name: string;
  category: "Wireframe" | "Diagramm" | "Planung" | "Overlay";
  description: string;
  build: () => Partial<NexusDiagram> & { elements: DiagramElement[] };
}

const GRAY: DiagramStyle = { stroke: "#495057", fill: "#f1f3f5" };
const MUTED: DiagramStyle = { stroke: "#868e96", fill: "#e9ecef" };
const ACCENT: DiagramStyle = { stroke: "#9c5b1f", fill: "#ffd8a8" };
const GREEN: DiagramStyle = { stroke: "#2b8a3e", fill: "#d3f9d8" };
const VIOLET: DiagramStyle = { stroke: "#5f3dc4", fill: "#e5dbff" };
const RED: DiagramStyle = { stroke: "#c92a2a", fill: "#ffe3e3" };

let seq = 0;
const id = (p: string) => `${p}${++seq}`;
const box = (label: string, x: number, y: number, width: number, height: number, style: DiagramStyle = GRAY, type: DiagramElement["type"] = "rectangle"): DiagramElement =>
  ({ id: id("t"), type, label, x, y, width, height, style });
const text = (label: string, x: number, y: number, fontSize = 20, stroke = "#1e1e1e"): DiagramElement =>
  ({ id: id("t"), type: "text", label, x, y, style: { fontSize, stroke } });
const link = (from: DiagramElement, to: DiagramElement, label?: string, routing: DiagramConnection["routing"] = "orthogonal"): DiagramConnection =>
  ({ id: id("c"), from: from.id, to: to.id, label, routing, endArrow: "arrow" });
const frame = (label: string, x: number, y: number, width: number, height: number, children: DiagramElement[]): DiagramElement[] => {
  const f: DiagramElement = { id: id("f"), type: "frame", label, x, y, width, height };
  for (const c of children) c.page = f.id;
  return [f, ...children];
};

function websiteWireframe() {
  const X = 0, Y = 0, W = 1200;
  const els = [
    box("Logo", X + 40, Y + 30, 140, 44, MUTED),
    box("Start   Leistungen   Über uns   Kontakt", X + 600, Y + 30, 460, 44, { stroke: "#868e96" }),
    box("Button", X + 1080, Y + 30, 90, 44, ACCENT, "rounded-rectangle"),
    box("Hero-Bild", X + 40, Y + 110, W - 80, 340, MUTED),
    text("Große Überschrift", X + 90, Y + 210, 40),
    text("Kurzer Untertitel, der das Angebot erklärt", X + 90, Y + 270, 22, "#495057"),
    box("Jetzt starten", X + 90, Y + 330, 180, 52, ACCENT, "rounded-rectangle"),
    box("Vorteil 1\nKurzer Text", X + 40, Y + 490, 350, 180),
    box("Vorteil 2\nKurzer Text", X + 425, Y + 490, 350, 180),
    box("Vorteil 3\nKurzer Text", X + 810, Y + 490, 350, 180),
    box("Footer · Impressum · Datenschutz", X + 40, Y + 710, W - 80, 80, MUTED),
  ];
  return { elements: frame("Website – Desktop", X, Y, W, 830, els), connections: [] };
}

function appWireframe() {
  const els = (x: number, title: string, body: DiagramElement[]) => frame(title, x, 0, 390, 780, [
    box("9:41                         ●●●", x + 15, 15, 360, 30, { stroke: "#adb5bd" }),
    text(title, x + 30, 70, 28),
    ...body,
    box("Start     Suche     Profil", x + 15, 700, 360, 60, MUTED, "rounded-rectangle"),
  ]);
  const a = els(0, "Übersicht", [
    box("Suchfeld", 30, 130, 330, 48, { stroke: "#868e96" }, "rounded-rectangle"),
    box("Karte 1", 30, 200, 330, 120, GRAY, "rounded-rectangle"),
    box("Karte 2", 30, 340, 330, 120, GRAY, "rounded-rectangle"),
    box("Karte 3", 30, 480, 330, 120, GRAY, "rounded-rectangle"),
    box("+", 300, 620, 60, 60, ACCENT, "circle"),
  ]);
  const b = els(460, "Detail", [
    box("Bild", 490, 130, 330, 220, MUTED),
    text("Titel des Eintrags", 490, 370, 22),
    text("Beschreibung in zwei bis drei Zeilen …", 490, 410, 16, "#495057"),
    box("Aktion", 490, 600, 330, 56, ACCENT, "rounded-rectangle"),
  ]);
  return { elements: [...a, ...b], connections: [link(a[4], b[0], "Tippen", "curved")] };
}

function loginPage() {
  const els = [
    box("Logo", 520, 60, 160, 60, MUTED),
    text("Willkommen zurück", 470, 150, 32),
    box("E-Mail", 420, 220, 360, 52, { stroke: "#868e96" }, "rounded-rectangle"),
    box("Passwort", 420, 290, 360, 52, { stroke: "#868e96" }, "rounded-rectangle"),
    text("Passwort vergessen?", 420, 356, 16, "#9c5b1f"),
    box("Anmelden", 420, 400, 360, 56, ACCENT, "rounded-rectangle"),
    box("Mit Google anmelden", 420, 476, 360, 52, { stroke: "#868e96" }, "rounded-rectangle"),
    text("Noch kein Konto? Registrieren", 470, 556, 16, "#495057"),
  ];
  return { elements: frame("Login", 300, 20, 600, 620, els), connections: [] };
}

function dashboard() {
  const els = [
    box("Navigation\n\nÜbersicht\nProjekte\nAufgaben\nEinstellungen", 0, 0, 220, 700, MUTED),
    box("Suche …", 250, 20, 500, 44, { stroke: "#868e96" }, "rounded-rectangle"),
    box("Profil", 1080, 20, 100, 44, GRAY, "rounded-rectangle"),
    box("Kennzahl 1\n1.234", 250, 90, 220, 110, GRAY, "rounded-rectangle"),
    box("Kennzahl 2\n87 %", 490, 90, 220, 110, GRAY, "rounded-rectangle"),
    box("Kennzahl 3\n42", 730, 90, 220, 110, GRAY, "rounded-rectangle"),
    box("Kennzahl 4\n5", 970, 90, 210, 110, GRAY, "rounded-rectangle"),
    box("Diagramm (Verlauf)", 250, 230, 620, 300, MUTED),
    box("Aktivitäten", 900, 230, 280, 450, GRAY),
    box("Tabelle", 250, 560, 620, 120, GRAY),
  ];
  return { elements: frame("Dashboard", -20, -20, 1220, 740, els), connections: [] };
}

function architecture() {
  const web = box("Web-App\n(Browser, PWA)", 0, 0, 200, 80, VIOLET, "rounded-rectangle");
  const desk = box("Desktop-App\n(Tauri)", 240, 0, 200, 80, VIOLET, "rounded-rectangle");
  const mob = box("iPad / Mobil", 480, 0, 200, 80, VIOLET, "rounded-rectangle");
  const api = box("API-Gateway / Edge Functions", 140, 160, 400, 80, ACCENT, "rounded-rectangle");
  const auth = box("Auth", 0, 320, 180, 80, GREEN, "rounded-rectangle");
  const db = box("Datenbank\n(Postgres + RLS)", 250, 320, 180, 90, GREEN, "rounded-rectangle");
  const st = box("Dateispeicher", 500, 320, 180, 80, GREEN, "rounded-rectangle");
  const ext = box("Externe Dienste\n(KI, E-Mail)", 250, 480, 180, 80, MUTED, "rounded-rectangle");
  return { elements: [web, desk, mob, api, auth, db, st, ext], connections: [link(web, api), link(desk, api), link(mob, api), link(api, auth), link(api, db), link(api, st), link(api, ext, "HTTPS")] };
}

function apiArchitecture() {
  return parseDsl(`layout: right
[Client] -> (API-Gateway) : HTTPS
(API-Gateway) -> {Token gültig?}
{Token gültig?} -> [Auth-Service] : nein
{Token gültig?} -> [Router] : ja
[Router] -> [Benutzer-Service]
[Router] -> [Projekt-Service]
[Router] -> [Datei-Service]
[Benutzer-Service] -> ((Datenbank))
[Projekt-Service] -> ((Datenbank))
[Datei-Service] -> ((Speicher))`).diagram;
}

function workflow() {
  return parseDsl(`(START) -> LOGIN -> DASHBOARD
DASHBOARD -> EINSTELLUNGEN
DASHBOARD -> PROJEKTE
PROJEKTE -> PROJEKTDETAILS`).diagram;
}

function decisionTree() {
  return parseDsl(`layout: down
(Anfrage) -> {Ist es dringend?}
{Ist es dringend?} -> {Kann ich es selbst?} : ja
{Ist es dringend?} -> [Einplanen] : nein
{Kann ich es selbst?} -> [Sofort erledigen] : ja
{Kann ich es selbst?} -> [Delegieren] : nein`).diagram;
}

function mindmap() {
  // als „lebende“ Mindmap: lässt sich danach über die Mindmap-Eingabe erweitern
  return mindMapToDiagram(mindMapFromOutline(`Projektidee
- Ziele
  - Kurzfristig
  - Langfristig
- Zielgruppe
- Funktionen
  - Muss
  - Kann
- Technik
- Zeitplan
- Risiken`));
}

function projectPlan() {
  const cols = ["Ideen", "Geplant", "In Arbeit", "Erledigt"];
  const els: DiagramElement[] = [];
  cols.forEach((c, i) => {
    els.push(box(c, i * 280, 0, 250, 56, i === 2 ? ACCENT : MUTED, "rounded-rectangle"));
    for (let k = 0; k < (i === 3 ? 2 : 3); k++) els.push({ id: id("t"), type: "sticky-note", label: `Aufgabe ${i * 3 + k + 1}`, x: i * 280 + 15, y: 80 + k * 190, width: 220, height: 170 });
  });
  const tl = [box("Phase 1\nKonzept", 0, 700, 250, 70, VIOLET, "rounded-rectangle"), box("Phase 2\nUmsetzung", 280, 700, 250, 70, VIOLET, "rounded-rectangle"), box("Phase 3\nTest", 560, 700, 250, 70, VIOLET, "rounded-rectangle"), box("Phase 4\nLaunch", 840, 700, 250, 70, GREEN, "rounded-rectangle")];
  return { elements: [...els, ...tl], connections: [link(tl[0], tl[1], undefined, "straight"), link(tl[1], tl[2], undefined, "straight"), link(tl[2], tl[3], undefined, "straight")] };
}

function database() {
  const users = box("users\n────────────\nid  uuid  PK\nemail  text\ncreated_at  timestamptz", 0, 0, 260, 150, GRAY);
  const projects = box("projects\n────────────\nid  uuid  PK\nowner_id  uuid  FK\nname  text", 380, 0, 260, 150, GRAY);
  const docs = box("documents\n────────────\nid  uuid  PK\nproject_id  uuid  FK\ncontent  jsonb\nrev  int", 380, 240, 260, 170, GRAY);
  const versions = box("versions\n────────────\nid  bigint  PK\ndocument_id  uuid  FK\ncontent  jsonb", 0, 260, 260, 150, GRAY);
  [users, projects, docs, versions].forEach((e) => (e.style = { ...e.style, fontFamily: "Cascadia", fontSize: 15, textAlign: "left" }));
  return { elements: [users, projects, docs, versions], connections: [link(projects, users, "1:n"), link(docs, projects, "1:n"), link(versions, docs, "1:n")] };
}

function orgChart() {
  return parseDsl(`layout: tree
[Geschäftsführung] -> [Technik]
[Geschäftsführung] -> [Marketing]
[Geschäftsführung] -> [Finanzen]
[Technik] -> [Frontend]
[Technik] -> [Backend]
[Marketing] -> [Social Media]
[Marketing] -> [Events]`).diagram;
}

function dataFlow() {
  return parseDsl(`layout: right
[Nutzer] -> (Eingabe prüfen) : Formular
(Eingabe prüfen) -> (Speichern) : gültig
(Eingabe prüfen) -> [Fehlermeldung] : ungültig
(Speichern) -> ((Datenbank))
(Speichern) -> (Benachrichtigen)
(Benachrichtigen) -> [Nutzer]`).diagram;
}

const tag = <T extends () => Partial<NexusDiagram> & { elements: DiagramElement[] }>(fn: T) => () => { seq = 0; return fn(); };

export const TEMPLATES: Template[] = [
  { id: "workflow", name: "Workflow", category: "Diagramm", description: "Ablauf von START über LOGIN und DASHBOARD zu Unterseiten", build: tag(workflow) },
  { id: "decision", name: "Entscheidungsbaum", category: "Diagramm", description: "Fragen als Rauten, Antworten als Pfeile", build: tag(decisionTree) },
  { id: "mindmap", name: "Mindmap", category: "Planung", description: "Zentrale Idee mit Ästen links und rechts", build: tag(mindmap) },
  { id: "architecture", name: "Softwarearchitektur", category: "Diagramm", description: "Clients, API, Auth, Datenbank, Speicher", build: tag(architecture) },
  { id: "api", name: "API-Architektur", category: "Diagramm", description: "Gateway, Token-Prüfung, Services", build: tag(apiArchitecture) },
  { id: "dataflow", name: "Datenfluss", category: "Diagramm", description: "Eingabe, Prüfung, Speichern, Benachrichtigung", build: tag(dataFlow) },
  { id: "database", name: "Datenbankdiagramm", category: "Diagramm", description: "Tabellen mit Spalten und Beziehungen", build: tag(database) },
  { id: "org", name: "Organigramm", category: "Diagramm", description: "Hierarchischer Baum", build: tag(orgChart) },
  { id: "website", name: "Website-Wireframe", category: "Wireframe", description: "Navigation, Hero, drei Vorteile, Footer", build: tag(websiteWireframe) },
  { id: "app", name: "App-Wireframe", category: "Wireframe", description: "Zwei Handy-Bildschirme mit Übergang", build: tag(appWireframe) },
  { id: "login", name: "Login-Seite", category: "Wireframe", description: "Anmeldeformular mit Google-Knopf", build: tag(loginPage) },
  { id: "dashboard", name: "Dashboard", category: "Wireframe", description: "Navigation, Kennzahlen, Diagramm, Tabelle", build: tag(dashboard) },
  { id: "status-display", name: "Status-Display", category: "Overlay", description: "Dunkle Statusanzeige: Status, Projekt, Kontingent, Hinweise, Prozesse, Fortschritt", build: () => ({ elements: withIds("sd", statusDisplay()) }) },
  { id: "project-overlay", name: "Projekt-Overlay", category: "Overlay", description: "Projekt auf einen Blick: Fortschritt, Aufgaben, Termine, Budget", build: () => ({ elements: withIds("po", projectOverlay()) }) },
  { id: "app-overlay", name: "App-Overlay (Handy)", category: "Overlay", description: "Dunkler Handy-Bildschirm mit Ring, Status und Prozessen", build: () => ({ elements: withIds("ao", appOverlay()) }) },
  { id: "plan", name: "Projektplanung", category: "Planung", description: "Kanban mit Haftnotizen und Zeitleiste", build: tag(projectPlan) },
];

export const RED_STYLE = RED;
