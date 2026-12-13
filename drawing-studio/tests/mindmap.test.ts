import { describe, expect, it } from "vitest";
import { addEntries, categoryOf, classify, colorsOf, createMindMap, mindMapFromOutline, mindMapToDiagram, parseEntries, removeNode, rootOf, similarity, type MindMap } from "../src/core/mindmap.ts";
import { overlaps } from "../src/core/layout.ts";
import { toSkeleton } from "../src/core/structured.ts";

let n = 0;
const ids = () => `n${++n}`;
const labelOfParent = (m: MindMap, label: string) => { const x = m.nodes.find((k) => k.label === label)!; return m.nodes.find((k) => k.id === x.parent)?.label; };

describe("Mindmap: Einordnung", () => {
  const base = () => mindMapFromOutline("Sommerfest\n- Essen\n  - Grillen\n- Musik\n- Fußball", "m1", ids);

  it("baut aus einer eingerückten Liste einen Baum", () => {
    const m = base();
    expect(rootOf(m).label).toBe("Sommerfest");
    expect(labelOfParent(m, "Essen")).toBe("Sommerfest");
    expect(labelOfParent(m, "Grillen")).toBe("Essen");
    expect(m.nodes).toHaveLength(5);
  });

  it("ordnet nach Wörtern, Wortstämmen und zusammengesetzten Wörtern ein", () => {
    const { map, placements } = addEntries(base(), "Würstchen grillen\nFußballtore aufbauen\nMusikanlage leihen", ids);
    expect(labelOfParent(map, "Würstchen grillen")).toBe("Grillen");
    expect(labelOfParent(map, "Fußballtore aufbauen")).toBe("Fußball");
    expect(labelOfParent(map, "Musikanlage leihen")).toBe("Musik");
    expect(placements.every((p) => !p.skipped)).toBe(true);
    expect(placements[0].reason).toContain("Grillen");
  });

  it("erkennt Termine, Kosten, Fragen und Aufgaben und legt Gruppen an", () => {
    const { map, placements } = addEntries(base(), "Aufbau 14.06. 10:00\nZelt 120 €\nWer bringt Stühle?\nGetränke bestellen\nPlakate drucken bis Freitag", ids);
    expect(labelOfParent(map, "Aufbau 14.06. 10:00")).toBe("Termine");
    expect(labelOfParent(map, "Zelt 120 €")).toBe("Kosten");
    expect(labelOfParent(map, "Wer bringt Stühle?")).toBe("Fragen");
    expect(labelOfParent(map, "Getränke bestellen")).toBe("Aufgaben");
    expect(labelOfParent(map, "Plakate drucken bis Freitag")).toBe("Termine"); // vorhandene Gruppe wird wiederverwendet
    expect(map.nodes.filter((k) => k.label === "Termine")).toHaveLength(1);
    expect(placements[0].reason).toBe("neue Gruppe „Termine“");
    expect(labelOfParent(map, "Termine")).toBe("Sommerfest");
  });

  it("nutzt vorhandene gleichnamige Gruppen (z. B. „Aufgaben“)", () => {
    const m = mindMapFromOutline("Umzug\n- Aufgaben\n- Kosten", "m2", ids);
    const { map } = addEntries(m, "Kartons besorgen\nTransporter 89 €", ids);
    expect(labelOfParent(map, "Kartons besorgen")).toBe("Aufgaben");
    expect(labelOfParent(map, "Transporter 89 €")).toBe("Kosten");
  });

  it("„A > B“ und „A: B“ ordnen gezielt ein und legen Oberbegriffe an", () => {
    const { map } = addEntries(base(), "Deko > Lichterketten\nDeko: Luftballons\nEssen > Salate > Nudelsalat\nSommerfest > Einladungen", ids);
    expect(labelOfParent(map, "Lichterketten")).toBe("Deko");
    expect(labelOfParent(map, "Luftballons")).toBe("Deko");
    expect(map.nodes.filter((k) => k.label === "Deko")).toHaveLength(1);
    expect(labelOfParent(map, "Nudelsalat")).toBe("Salate");
    expect(labelOfParent(map, "Salate")).toBe("Essen");
    expect(labelOfParent(map, "Einladungen")).toBe("Sommerfest");
  });

  it("Uhrzeiten und Links sind kein „Thema: Begriff“", () => {
    expect(parseEntries("Treffen 14:30")[0].path).toEqual([]);
    expect(parseEntries("https://example.org")[0].path).toEqual([]);
    expect(parseEntries("Ort: Stadtpark")[0].path).toEqual(["Ort"]);
  });

  it("eingerückte Zeilen hängen an der Zeile darüber", () => {
    const { map } = addEntries(base(), "Spiele\n  Sackhüpfen\n  Tauziehen\n    Seil besorgen", ids);
    expect(labelOfParent(map, "Sackhüpfen")).toBe("Spiele");
    expect(labelOfParent(map, "Seil besorgen")).toBe("Tauziehen");
  });

  it("doppelte Begriffe werden nicht noch einmal angelegt", () => {
    const { map, placements } = addEntries(base(), "musik", ids);
    expect(map.nodes).toHaveLength(5);
    expect(placements[0].skipped).toBe(true);
  });

  it("Unbekanntes wird ein neuer Ast", () => {
    const m = base();
    const c = classify(m, "Wetter");
    expect(c.reason).toBe("neuer Ast");
    expect(c.parent).toBe(rootOf(m).id);
  });

  it("Hilfsfunktionen", () => {
    expect(similarity("Fußballtraining", "Fußball")).toBeGreaterThan(1.5);
    expect(similarity("Katze", "Auto")).toBe(0);
    expect(categoryOf("Zahnarzt am 3.2.")?.name).toBe("Termine");
    expect(categoryOf("Hallo")).toBeNull();
    const m = base();
    const essen = m.nodes.find((k) => k.label === "Essen")!;
    expect(removeNode(m, essen.id).nodes.map((k) => k.label)).toEqual(["Sommerfest", "Musik", "Fußball"]);
  });
});

describe("Mindmap: Zeichnen", () => {
  it("liefert überlappungsfreie Knoten, Verbindungen und Zuordnungsdaten", () => {
    const { map } = addEntries(mindMapFromOutline("Projekt\n- Ziele\n- Team\n- Technik\n- Zeitplan", "m3", ids), "Ziel A\nZiel B\nTeam Frontend\nTeam Backend\nTermin 1.2.\nBudget 500 €", ids);
    const d = mindMapToDiagram(map, { x: 100, y: 50 });
    expect(d.elements).toHaveLength(map.nodes.length);
    expect(d.connections).toHaveLength(map.nodes.length - 1);
    const root = d.elements.find((e) => e.meta?.mindParent === null)!;
    expect(root.type).toBe("ellipse");
    expect([root.x, root.y]).toEqual([100, 50]);
    expect(overlaps(d.elements.map((e) => ({ id: e.id, width: e.width!, height: e.height! })), new Map(d.elements.map((e) => [e.id, { x: e.x!, y: e.y! }])))).toEqual([]);
    // Äste auf beiden Seiten
    expect(d.elements.some((e) => e.x! > root.x! + root.width!)).toBe(true);
    expect(d.elements.some((e) => e.x! + e.width! < root.x!)).toBe(true);
    // Skelett trägt die Zuordnung in customData
    const sk = toSkeleton(d);
    expect(sk.filter((s) => (s.customData as Record<string, unknown> | undefined)?.mindmap === "m3")).toHaveLength(map.nodes.length * 2 - 1);
  });

  it("Kinder erben die Astfarbe, eigene Farben bleiben", () => {
    const m = mindMapFromOutline("X\n- A\n  - A1\n- B", "m4", ids);
    const a = m.nodes.find((k) => k.label === "A")!;
    a.stroke = "#000000"; a.fill = "#ffffff";
    const c = colorsOf(m);
    expect(c.get(m.nodes.find((k) => k.label === "A1")!.id)).toEqual(["#000000", "#ffffff"]);
    expect(c.get(m.nodes.find((k) => k.label === "B")!.id)![0]).not.toBe("#000000");
  });

  it("lange Begriffe werden umbrochen", () => {
    const m = createMindMap("Mitte", "m5", ids);
    const { map } = addEntries(m, "Ein sehr langer Begriff, der nicht in eine einzige Zeile passt", ids);
    const d = mindMapToDiagram(map);
    expect(d.elements[1].label!.split("\n").length).toBeGreaterThan(1);
  });
});
