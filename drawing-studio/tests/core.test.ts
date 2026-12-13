import { describe, expect, it } from "vitest";
import { mergeElements, sceneFingerprint } from "../src/core/merge.ts";
import { layoutGraph, overlaps } from "../src/core/layout.ts";
import { parseDsl } from "../src/core/dsl.ts";
import { normalizeDiagram, toDiagram, toSkeleton, validateDiagram, outline, type RawElement } from "../src/core/structured.ts";
import { TEMPLATES } from "../src/core/templates.ts";
import { COMPONENTS, searchComponents } from "../src/core/components.ts";
import { buildPdf } from "../src/core/pdf.ts";
import { renderSvg } from "../src/core/svg.ts";
import { parseNativeOrExcalidraw, toNativeFile, newDoc, sanitizeContent } from "../src/core/doc.ts";

const el = (id: string, version: number, nonce = 1, extra: Partial<RawElement> = {}) =>
  ({ id, type: "rectangle", x: 0, y: 0, width: 10, height: 10, version, versionNonce: nonce, ...extra }) as RawElement & { version: number; versionNonce: number };

describe("Zusammenführen (Sync)", () => {
  it("nimmt pro Element die höhere Version", () => {
    const r = mergeElements([el("a", 2), el("b", 1)], [el("a", 1), el("b", 3)]);
    expect(r.elements.map((e) => [e.id, e.version])).toEqual([["a", 2], ["b", 3]]);
    expect(r.changedLocal).toBe(true);
    expect(r.changedRemote).toBe(true);
  });
  it("behält Elemente, die nur eine Seite hat, und überträgt Löschungen", () => {
    const r = mergeElements([el("a", 1), el("l", 1)], [el("a", 2, 1, { isDeleted: true }), el("r", 1)]);
    const ids = r.elements.map((e) => e.id).sort();
    expect(ids).toEqual(["a", "l", "r"]);
    expect(r.elements.find((e) => e.id === "a")!.isDeleted).toBe(true);
  });
  it("entscheidet Gleichstand deterministisch (gleiches Ergebnis auf beiden Geräten)", () => {
    const x = mergeElements([el("a", 5, 9)], [el("a", 5, 3)]);
    const y = mergeElements([el("a", 5, 3)], [el("a", 5, 9)]);
    expect(x.elements[0].versionNonce).toBe(3);
    expect(y.elements[0].versionNonce).toBe(3);
  });
  it("erkennt echte Konflikte mit Basisstand", () => {
    const r = mergeElements([el("a", 3, 1)], [el("a", 4, 2)], [el("a", 2)]);
    expect(r.conflicts).toEqual(["a"]);
    const none = mergeElements([el("a", 2)], [el("a", 4)], [el("a", 2)]);
    expect(none.conflicts).toEqual([]);
  });
  it("Fingerabdruck ändert sich nur bei Änderungen", () => {
    expect(sceneFingerprint([el("a", 1)])).toBe(sceneFingerprint([el("a", 1)]));
    expect(sceneFingerprint([el("a", 1)])).not.toBe(sceneFingerprint([el("a", 2)]));
  });
});

describe("Automatisches Layout", () => {
  const nodes = ["s", "l", "d", "e", "p", "pd"].map((id) => ({ id, width: 160, height: 60 }));
  const edges = [{ from: "s", to: "l" }, { from: "l", to: "d" }, { from: "d", to: "e" }, { from: "d", to: "p" }, { from: "p", to: "pd" }];
  for (const mode of ["down", "right", "tree", "mindmap"] as const) {
    it(`ordnet ohne Überlappung an (${mode})`, () => {
      const pos = layoutGraph(nodes, edges, { mode });
      expect(pos.size).toBe(nodes.length);
      expect(overlaps(nodes, pos)).toEqual([]);
    });
  }
  it("down: jeder Nachfolger liegt unter seinem Vorgänger", () => {
    const pos = layoutGraph(nodes, edges, { mode: "down" });
    for (const e of edges) expect(pos.get(e.to)!.y).toBeGreaterThan(pos.get(e.from)!.y);
  });
  it("kommt mit Zyklen und großen Graphen zurecht", () => {
    const big = Array.from({ length: 2000 }, (_, i) => ({ id: `n${i}`, width: 100, height: 40 }));
    const es = big.slice(1).map((n, i) => ({ from: `n${Math.floor(i / 3)}`, to: n.id }));
    es.push({ from: "n1999", to: "n0" });
    const t = performance.now();
    const pos = layoutGraph(big, es, { mode: "down" });
    expect(pos.size).toBe(2000);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});

describe("Text zu Diagramm", () => {
  it("liest den Beispiel-Workflow", () => {
    const { diagram, warnings } = parseDsl("START -> LOGIN -> DASHBOARD\nDASHBOARD -> EINSTELLUNGEN\nDASHBOARD -> PROJEKTE\nPROJEKTE -> PROJEKTDETAILS");
    expect(warnings).toEqual([]);
    expect(diagram.elements.map((e) => e.label)).toEqual(["START", "LOGIN", "DASHBOARD", "EINSTELLUNGEN", "PROJEKTE", "PROJEKTDETAILS"]);
    expect(diagram.connections!).toHaveLength(5);
  });
  it("versteht Formen, Beschriftungen und Pfeilarten", () => {
    const { diagram } = parseDsl("{Eingeloggt?} -> [Dashboard] : ja\n(A) <-> ((B))\nA -- C\nA ..> D");
    expect(diagram.elements[0].type).toBe("diamond");
    expect(diagram.elements[1].type).toBe("rectangle");
    expect(diagram.connections![0].label).toBe("ja");
    expect(diagram.connections![1].startArrow).toBe("arrow");
    expect(diagram.connections![2].endArrow).toBeNull();
    expect(diagram.connections![3].style?.strokeStyle).toBe("dashed");
    expect(diagram.elements.find((e) => e.label === "B")!.type).toBe("circle");
  });
  it("macht aus einer eingerückten Liste eine Mindmap", () => {
    const { diagram } = parseDsl("- Idee\n  - A\n    - A1\n  - B");
    expect(diagram.layout).toBe("mindmap");
    expect(diagram.connections!.map((c) => [c.from, c.to])).toEqual([["n1", "n2"], ["n2", "n3"], ["n1", "n4"]]);
  });
});

describe("Strukturiertes Format", () => {
  const scene: RawElement[] = [
    { id: "a", type: "rectangle", x: 0, y: 0, width: 100, height: 50, roundness: { type: 3 }, boundElements: [{ id: "ta", type: "text" }, { id: "ar", type: "arrow" }], groupIds: ["g1"], customData: { layer: "L2" } },
    { id: "ta", type: "text", x: 10, y: 10, width: 80, height: 20, text: "LOGIN", originalText: "LOGIN", containerId: "a" },
    { id: "b", type: "diamond", x: 0, y: 150, width: 120, height: 80, groupIds: ["g1"] },
    { id: "ar", type: "arrow", x: 50, y: 50, width: 0, height: 100, points: [[0, 0], [0, 100]], startBinding: { elementId: "a" }, endBinding: { elementId: "b" }, elbowed: true, endArrowhead: "arrow", startArrowhead: null, boundElements: [{ id: "tl", type: "text" }] },
    { id: "tl", type: "text", x: 0, y: 0, width: 10, height: 10, text: "weiter", containerId: "ar" },
    { id: "gone", type: "ellipse", x: 0, y: 0, width: 1, height: 1, isDeleted: true },
    { id: "f", type: "frame", x: -20, y: -20, width: 300, height: 300, name: "Seite A" },
  ];
  it("exportiert Elemente, Beschriftungen, Verbindungen, Gruppen, Ebenen, Seiten", () => {
    const d = toDiagram(scene, { title: "Test", layers: [{ id: "L2", name: "Oben", visible: true, locked: false }] });
    expect(d.format).toBe("nexus-diagram");
    expect(d.elements.map((e) => e.id)).toEqual(["a", "b"]);
    expect(d.elements[0]).toMatchObject({ type: "rounded-rectangle", label: "LOGIN", layer: "L2", groups: ["g1"] });
    expect(d.connections[0]).toMatchObject({ from: "a", to: "b", routing: "orthogonal", label: "weiter", endArrow: "arrow" });
    expect(d.groups).toEqual([{ id: "g1", elements: ["a", "b"] }]);
    expect(d.pages[0].name).toBe("Seite A");
    expect(d.summary!.outline).toContain("LOGIN");
    expect(d.summary!.outline).toContain("→ diamond");
  });
  it("Rundreise: Diagramm → Skelett enthält alle Knoten und Bindungen", () => {
    const d = toDiagram(scene);
    const sk = toSkeleton(d);
    expect(sk.find((s) => s.id === "a")!.type).toBe("rectangle");
    const arrow = sk.find((s) => s.type === "arrow")!;
    expect(arrow.start).toEqual({ id: "a" });
    expect(arrow.end).toEqual({ id: "b" });
    expect(arrow.elbowed).toBe(true);
  });
  it("ergänzt Größe und Position und validiert Eingaben von Claude", () => {
    const n = normalizeDiagram({ elements: [{ id: "x", type: "rectangle", label: "Hallo" }, { id: "y", type: "circle" }], connections: [{ id: "c", from: "x", to: "y" }] });
    expect(n.elements.every((e) => typeof e.x === "number" && typeof e.width === "number")).toBe(true);
    expect(validateDiagram({ elements: [{ id: "a", type: "stern" }], connections: [{ id: "c", from: "a", to: "zz" }] }).ok).toBe(false);
    expect(validateDiagram({ elements: [{ id: "a", type: "rectangle" }] }).ok).toBe(true);
  });
  it("Gliederung zeigt Verzweigungen", () => {
    const { diagram } = parseDsl("START -> LOGIN -> DASHBOARD\nDASHBOARD -> EINSTELLUNGEN\nDASHBOARD -> PROJEKTE\nPROJEKTE -> PROJEKTDETAILS");
    const o = outline(normalizeDiagram(diagram));
    expect(o.split("\n")).toEqual(["START", "  → LOGIN", "    → DASHBOARD", "      → EINSTELLUNGEN", "      → PROJEKTE", "        → PROJEKTDETAILS"]);
  });
});

describe("Vorlagen", () => {
  it.each(TEMPLATES.map((t) => [t.id, t]))("%s erzeugt gültige Skelette", (_, t) => {
    const d = t.build();
    expect(validateDiagram(d).ok).toBe(true);
    const sk = toSkeleton(d);
    expect(sk.length).toBeGreaterThan(2);
    const ids = new Set(sk.map((s) => s.id));
    for (const s of sk) if (s.type === "arrow") { if (s.start) expect(ids.has((s.start as { id: string }).id)).toBe(true); if (s.end) expect(ids.has((s.end as { id: string }).id)).toBe(true); }
  });
});

describe("Komponentenbibliothek", () => {
  it.each(COMPONENTS.map((c) => [c.id, c]))("%s ist gültig und einfügbar", (_, c) => {
    const d = c.build();
    expect(validateDiagram(d).ok).toBe(true);
    expect(toSkeleton(d).length).toBeGreaterThanOrEqual(1);
  });
  it("mehrteilige Bausteine sind gruppiert, jede Einfügung mit eigener Gruppe und eigenen IDs", () => {
    const c = COMPONENTS.find((x) => x.id === "modal")!;
    const a = c.build(), b = c.build();
    const ga = new Set(a.elements.flatMap((e) => e.groups ?? [])), gb = new Set(b.elements.flatMap((e) => e.groups ?? []));
    expect(ga.size).toBe(1);
    expect(a.elements.every((e) => e.groups?.length === 1)).toBe(true);
    expect([...ga][0]).not.toBe([...gb][0]);
    expect(a.elements.map((e) => e.id).some((id) => b.elements.some((x) => x.id === id))).toBe(false);
  });
  it("Suche findet nach Name und Kategorie", () => {
    expect(searchComponents("daten").map((c) => c.id)).toEqual(expect.arrayContaining(["database", "db-table"]));
    expect(searchComponents("ablauf").every((c) => c.category === "Ablauf")).toBe(true);
    expect(searchComponents("").length).toBe(COMPONENTS.length);
  });
});

describe("PDF und SVG", () => {
  it("schreibt ein gültiges PDF mit Querverweistabelle", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pdf = buildPdf([{ jpeg, width: 800, height: 600 }, { jpeg, width: 100, height: 100 }], { title: "Übersicht (1)" });
    const s = new TextDecoder("latin1").decode(pdf);
    expect(s.startsWith("%PDF-1.4")).toBe(true);
    expect(s).toContain("/Count 2");
    expect(s).toContain("(Uebersicht \\(1\\))");
    const xref = Number(s.match(/startxref\n(\d+)/)![1]);
    expect(s.slice(xref, xref + 4)).toBe("xref");
    // jede Objekt-Position zeigt auf „n 0 obj“
    const offs = [...s.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
    offs.forEach((o, i) => expect(s.startsWith(`${i + 1} 0 obj`, o)).toBe(true));
  });
  it("rendert SVG und maskiert Text", () => {
    const svg = renderSvg([{ id: "t", type: "text", x: 0, y: 0, width: 50, height: 20, text: "<script>alert(1)</script>" }, { id: "r", type: "rectangle", x: 10, y: 10, width: 20, height: 20, strokeColor: "red\" onload=\"x" }]);
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).not.toContain("onload");
  });
});

describe("Natives Format und Import", () => {
  it("Rundreise .nexusdraw", () => {
    const d = newDoc({ title: "Plan" });
    d.content.elements = [el("a", 1)];
    const back = parseNativeOrExcalidraw(JSON.parse(JSON.stringify(toNativeFile(d))));
    expect(back.title).toBe("Plan");
    expect(back.content.elements).toHaveLength(1);
  });
  it("importiert .excalidraw und verwirft unsichere Dateien", () => {
    const back = parseNativeOrExcalidraw({ type: "excalidraw", elements: [el("a", 1)], appState: { viewBackgroundColor: "#000" }, files: { f: { id: "f", mimeType: "text/html", dataURL: "data:text/html,<b>" }, g: { id: "g", mimeType: "image/png", dataURL: "data:image/png;base64,AA" } } });
    expect(back.content.appState.viewBackgroundColor).toBe("#000");
    expect(Object.keys(back.content.files)).toEqual(["g"]);
  });
  it("lehnt Unbekanntes ab und bereinigt kaputte Inhalte", () => {
    expect(() => parseNativeOrExcalidraw({ foo: 1 })).toThrow();
    const c = sanitizeContent({ elements: [null, { id: 1 }, { id: "ok", type: "text" }], meta: { layers: [] } });
    expect(c.elements).toHaveLength(1);
    expect(c.meta.layers[0].id).toBe("default");
  });
});
