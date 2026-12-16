import { describe, expect, it } from "vitest";
import { mindMapFromOutline } from "../src/core/mindmap.ts";
import { addIdeas, VAULT_MAP_ID } from "../src/core/vault.ts";
import { addFiles, buildGraph, communities, communityNames, explain, extractCode, godNodes, graphifyJson, graphReport, query, shortestPath, suggestedQuestions, surprising, wikiFiles } from "../src/core/graphify.ts";

const NOW = "2026-12-16T12:00:00.000Z";
const vault = () => addIdeas(mindMapFromOutline("Meine Ideen\n- Musik\n  - Festival\n  - Playlist\n  - DJ-Set\n- Schule\n  - Physik\n  - Mathe\n  - Referat", VAULT_MAP_ID), [
  { text: "Musik > Festival Kosten", note: "Bühne, Technik [[Festival]]" },
  { text: "Schule > Physik Referat Schall", note: "Schallwellen beim [[DJ-Set]] erklären", tags: ["schall"] },
  { text: "Musik > Lautsprecher Schall", tags: ["schall"] },
], NOW).map;
const id = (m: ReturnType<typeof vault>, l: string) => m.nodes.find((n) => n.label === l)!.id;

describe("Graphify im Vault", () => {
  it("Kanten mit Herkunft: EXTRACTED, INFERRED, AMBIGUOUS", () => {
    const g = buildGraph(vault());
    expect(g.edges.some((e) => e.relation === "gehört_zu" && e.confidence === "EXTRACTED")).toBe(true);
    expect(g.edges.some((e) => e.relation === "verweist_auf" && e.confidence === "EXTRACTED")).toBe(true);
    expect(g.edges.some((e) => e.relation === "gleiches_schlagwort" && e.confidence === "INFERRED")).toBe(true);
    expect(new Set(g.edges.map((e) => `${e.from}|${e.to}`)).size).toBe(g.edges.length);
  });

  it("findet Gruppen (Musik und Schule getrennt), God Nodes, überraschende Verbindungen, Fragen", () => {
    const m = vault();
    const g = buildGraph(m);
    const c = communities(g);
    expect(c.get(id(m, "Playlist"))).toBe(c.get(id(m, "Musik")));
    expect(c.get(id(m, "Mathe"))).toBe(c.get(id(m, "Schule")));
    expect(c.get(id(m, "Mathe"))).not.toBe(c.get(id(m, "Playlist")));
    expect(communityNames(g, c).size).toBeGreaterThanOrEqual(2);
    expect(godNodes(g)[0].degree).toBeGreaterThan(1);
    const s = surprising(g, c, m);
    expect(s.some((x) => [x.edge.from, x.edge.to].includes(id(m, "DJ-Set")))).toBe(true);
    expect(suggestedQuestions(g, c, m).length).toBeGreaterThan(0);
  });

  it("path, explain und query", () => {
    const m = vault();
    const g = buildGraph(m);
    const p = shortestPath(g, id(m, "Mathe"), id(m, "DJ-Set"))!;
    expect(p.nodes[0]).toBe(id(m, "Mathe"));
    expect(p.nodes[p.nodes.length - 1]).toBe(id(m, "DJ-Set"));
    expect(p.nodes).not.toContain(g.rootId); // Weg über Schall/Referat, nicht über die Mitte
    expect(explain(g, m, id(m, "DJ-Set")).lines.join(" ")).toContain("Physik Referat Schall");
    const q = query(g, m, "Was verbindet Mathe mit DJ-Set?");
    expect(q.title).toContain("Weg");
    expect(query(g, m, "Schall").nodes.length).toBeGreaterThan(1);
  });

  it("Bericht, graph.json, Wiki", () => {
    const m = vault();
    expect(graphReport(m)).toContain("## God Nodes");
    const j = graphifyJson(m);
    expect(j.links.every((l) => ["EXTRACTED", "INFERRED", "AMBIGUOUS"].includes(l.confidence))).toBe(true);
    expect(j.nodes.every((n) => typeof n.community === "number")).toBe(true);
    const w = wikiFiles(m);
    expect(w[0].path).toBe("wiki/index.md");
    expect(w.length).toBeGreaterThan(2);
  });
});

describe("Dateien und Code", () => {
  it("liest Klassen, Funktionen, Importe", () => {
    const c = extractCode("app.ts", "import { x } from './util'\nexport class App {}\nexport async function start() {}\nconst run = () => 1\n");
    expect(c).toEqual({ classes: ["App"], functions: ["start", "run"], imports: ["./util"] });
    expect(extractCode("a.py", "from os import path\nimport json\nclass A:\n  def go(self): pass\n")).toMatchObject({ classes: ["A"], functions: ["go"], imports: ["os", "json"] });
  });

  it("legt Dateien an, verknüpft Importe, nichts doppelt", () => {
    const files = [
      { path: "src/app.ts", text: "import { u } from './util'\nexport class App {}" },
      { path: "src/util.ts", text: "export function u() {}" },
      { path: "notes/Plan.md", text: "# Projektplan\nErst bauen" },
      { path: "bild.png", text: "" },
    ];
    const r = addFiles(vault(), files, NOW);
    expect(r.added).toBe(4); // app.ts, App, util.ts, Projektplan
    const g = buildGraph(r.map);
    expect(g.edges.some((e) => e.relation === "importiert")).toBe(true);
    expect(r.map.nodes.find((n) => n.label === "Projektplan")!.note).toContain("Erst bauen");
    expect(addFiles(r.map, files, NOW).added).toBe(0);
  });
});
