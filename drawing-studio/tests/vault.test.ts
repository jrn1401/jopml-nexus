import { describe, expect, it } from "vitest";
import { mindMapFromOutline, mindMapToDiagram, rootOf, type MindMap } from "../src/core/mindmap.ts";
import { toSkeleton } from "../src/core/structured.ts";
import { emptyContent } from "../src/core/doc.ts";
import { skeletonToRaw } from "../mcp/src/drawings.ts";
import {
  addIdeas, applyNotes, graphJson, graphLayout, ideasFromInbox, mergeNodes, moveNode, parseNote, reviewVault,
  vaultFiles, vaultFromElements, vaultLinks, vaultOutline, VAULT_MAP_ID, wikiLinks,
} from "../src/core/vault.ts";

const parentLabel = (m: MindMap, label: string) => { const x = m.nodes.find((k) => k.label === label)!; return m.nodes.find((k) => k.id === x.parent)?.label; };
const base = () => mindMapFromOutline("Meine Ideen\n- Nexus\n  - KI-Netz\n- Schule\n- Musik", VAULT_MAP_ID);
const NOW = "2026-12-15T22:00:00.000Z";

describe("Ideen-Vault: Ideen hinzufügen", () => {
  it("ordnet neue Ideen ein und setzt Status, Datum, Herkunft und #Schlagwörter", () => {
    const { map, placements } = addIdeas(base(), [
      { text: "KI-Netz für Freunde öffnen #community" },
      { text: "Nexus > Login mit Apple", note: "Nach Google als zweiter Weg", source: "claude" },
      { text: "Mathe lernen bis 20.12." },
    ], NOW);
    expect(parentLabel(map, "KI-Netz für Freunde öffnen")).toBe("KI-Netz");
    const apple = map.nodes.find((n) => n.label === "Login mit Apple")!;
    expect(parentLabel(map, "Login mit Apple")).toBe("Nexus");
    expect(apple).toMatchObject({ status: "neu", created: NOW, source: "claude", note: "Nach Google als zweiter Weg" });
    expect(map.nodes.find((n) => n.label.startsWith("KI-Netz für"))!.tags).toEqual(["community"]);
    expect(placements).toHaveLength(3);
  });

  it("überspringt Doppelte", () => {
    const { placements } = addIdeas(base(), [{ text: "Musik" }], NOW);
    expect(placements[0].skipped).toBe(true);
  });
});

describe("Ideen-Vault: Speichern als Zeichnung und zurücklesen", () => {
  it("überlebt den Weg Mindmap → Elemente → Mindmap inkl. Notiz, Status und Schlagwörtern", () => {
    const { map } = addIdeas(base(), [{ text: "Nexus > Spenden-Knopf", note: "Ko-fi oder PayPal", tags: ["geld"] }], NOW);
    const raw = skeletonToRaw(toSkeleton(mindMapToDiagram(map)) as never);
    const back = vaultFromElements(raw)!;
    expect(back).not.toBeNull();
    expect(rootOf(back).label).toBe("Meine Ideen");
    expect(back.nodes).toHaveLength(map.nodes.length);
    expect(back.nodes.find((n) => n.label === "Spenden-Knopf")).toMatchObject({ note: "Ko-fi oder PayPal", tags: ["geld"], status: "neu", created: NOW });
    expect(parentLabel(back, "Spenden-Knopf")).toBe("Nexus");
  });

  it("liefert null, wenn kein Vault in der Zeichnung ist, und ignoriert gelöschte Elemente", () => {
    expect(vaultFromElements([])).toBeNull();
    const raw = skeletonToRaw(toSkeleton(mindMapToDiagram(base())) as never).map((e) => ({ ...e, isDeleted: true }));
    expect(vaultFromElements(raw)).toBeNull();
  });
});

describe("Ideen-Vault: verschieben, zusammenführen, prüfen", () => {
  it("verschiebt nie unter eigene Unterpunkte", () => {
    const m = base();
    const nexus = m.nodes.find((n) => n.label === "Nexus")!, ki = m.nodes.find((n) => n.label === "KI-Netz")!;
    expect(moveNode(m, nexus.id, ki.id)).toBe(m);
    expect(parentLabel(moveNode(m, ki.id, m.nodes.find((n) => n.label === "Schule")!.id), "KI-Netz")).toBe("Schule");
  });

  it("führt Doppelte zusammen und behält Notizen und Unterpunkte", () => {
    let { map } = addIdeas(base(), [{ text: "Schule > Lernplan Mathe", note: "A" }, { text: "Musik > Lernplan Mathematik", note: "B" }], NOW);
    const a = map.nodes.find((n) => n.label === "Lernplan Mathe")!, b = map.nodes.find((n) => n.label === "Lernplan Mathematik")!;
    map = mergeNodes(map, a.id, b.id);
    expect(map.nodes.find((n) => n.id === b.id)).toBeUndefined();
    expect(map.nodes.find((n) => n.id === a.id)!.note).toContain("A");
    expect(map.nodes.find((n) => n.id === a.id)!.note).toContain("B");
  });

  it("schlägt Doppelte, besseren Ast, volle Äste und liegengebliebene Ideen vor", () => {
    let { map } = addIdeas(base(), [{ text: "Schule > Lernplan" }, { text: "Musik > Lernplan" }], "2026-11-01T00:00:00.000Z");
    map = { id: map.id, nodes: [...map.nodes, { id: "x1", label: "KI-Netz Tokens teilen", parent: rootOf(map).id, created: NOW }] };
    for (let i = 0; i < 12; i++) map.nodes.push({ id: `m${i}`, label: `Lied ${i}`, parent: map.nodes.find((n) => n.label === "Musik")!.id, created: NOW });
    const s = reviewVault(map, Date.parse(NOW));
    expect(s.some((x) => x.kind === "doppelt")).toBe(true);
    expect(s.find((x) => x.kind === "verschieben" && x.id === "x1")).toBeTruthy();
    expect(s.some((x) => x.kind === "aufteilen")).toBe(true);
    expect(s.some((x) => x.kind === "liegt")).toBe(true);
    expect(s.filter((x) => x.kind === "doppelt")).toHaveLength(1); // „Lied 1“ ≠ „Lied 2“, „KI-Netz“ ≠ „KI-Netz Tokens teilen“
  });
});

describe("Ideen-Vault: Verknüpfungen und Graph", () => {
  it("verknüpft über Wörter, Schlagwörter und [[Wikilinks]]", () => {
    const { map } = addIdeas(base(), [
      { text: "Schule > Referat Klimawandel", tags: ["klima"] },
      { text: "Musik > Song über Klimawandel", tags: ["klima"] },
      { text: "Musik > Playlist", note: "siehe [[Referat Klimawandel]]" },
    ], NOW);
    const links = vaultLinks(map).filter((l) => l.kind === "verwandt");
    const id = (l: string) => map.nodes.find((n) => n.label === l)!.id;
    const has = (a: string, b: string) => links.some((l) => (l.from === id(a) && l.to === id(b)) || (l.from === id(b) && l.to === id(a)));
    expect(has("Referat Klimawandel", "Song über Klimawandel")).toBe(true);
    expect(has("Playlist", "Referat Klimawandel")).toBe(true);
    expect(wikiLinks("a [[B|x]] [[C#h]]")).toEqual(["B", "C"]);
  });

  it("legt alle Knoten im Bild ab", () => {
    const m = addIdeas(base(), Array.from({ length: 20 }, (_, i) => ({ text: `Idee Nummer ${i}` })), NOW).map;
    const pos = graphLayout(m, vaultLinks(m), { width: 800, height: 600 }, 120);
    expect(pos.size).toBe(m.nodes.length);
    for (const p of pos.values()) { expect(Number.isFinite(p.x)).toBe(true); expect(Number.isFinite(p.y)).toBe(true); }
  });

  it("graph.json im node-link-Format", () => {
    const g = graphJson(base());
    expect(g.nodes).toHaveLength(5);
    expect(g.links.every((l) => l.relation === "gehört_zu" || l.relation === "verwandt")).toBe(true);
  });
});

describe("Ideen-Vault: Obsidian", () => {
  it("schreibt Ordner pro Ast, Frontmatter und Wikilinks", () => {
    const { map } = addIdeas(base(), [{ text: "KI-Netz > Tokens teilen", note: "Wer mehr Rechenleistung hat, gibt ab", tags: ["ki"] }], NOW);
    const files = vaultFiles(map);
    const f = files.find((x) => x.path === "Nexus/Tokens teilen.md")!;
    expect(f).toBeTruthy();
    expect(f.content).toMatch(/^---\nid: /);
    expect(f.content).toContain("eltern: \"[[KI-Netz]]\"");
    expect(f.content).toContain("tags: [ki]");
    expect(f.content).toContain("Gehört zu: [[KI-Netz]]");
    expect(files.some((x) => x.path === "Meine Ideen.md")).toBe(true);
    expect(files.some((x) => x.path === "graph.json")).toBe(true);
  });

  it("liest Notizen zurück: Änderungen und neue Dateien aus Obsidian", () => {
    const { map } = addIdeas(base(), [{ text: "KI-Netz > Tokens teilen" }], NOW);
    const files = vaultFiles(map);
    const f = files.find((x) => x.path === "Nexus/Tokens teilen.md")!;
    const edited = f.content.replace("status: neu", "status: in Arbeit").replace("# Tokens teilen", "# Tokens teilen\n\nNeue Notiz aus Obsidian #wichtig");
    const r = applyNotes(map, [
      { path: f.path, text: edited },
      { path: "Schule/Physik Referat.md", text: "# Physik Referat\n\nBis Freitag" },
      { path: "LIESMICH.md", text: "x" },
      { path: ".obsidian/app.json", text: "{}" },
    ], NOW);
    expect(r.changed).toBe(1);
    expect(r.added).toBe(1);
    const t = r.map.nodes.find((n) => n.label === "Tokens teilen")!;
    expect(t.status).toBe("in Arbeit");
    expect(t.note).toBe("Neue Notiz aus Obsidian #wichtig");
    expect(t.tags).toContain("wichtig");
    expect(parentLabel(r.map, "Physik Referat")).toBe("Schule");
    // unverändert erneut einlesen → keine Änderung
    expect(applyNotes(r.map, vaultFiles(r.map).filter((x) => x.path.endsWith(".md")).map((x) => ({ path: x.path, text: x.content })), NOW).changed).toBe(0);
  });

  it("parseNote ohne Frontmatter nimmt den Dateinamen", () => {
    expect(parseNote("A/Neue Idee.md", "Text")).toMatchObject({ label: "Neue Idee", note: "Text", folder: "A" });
  });
});

describe("Ideen-Vault: Eingang von KIs", () => {
  it("liest Textelemente und Skelett-Texte, eine Idee pro Zeile, mit Notiz/Schlagwörtern/Quelle", () => {
    const c = emptyContent();
    c.elements = [
      { id: "t1", type: "text", text: "Idee A\nNexus > Idee B", isDeleted: false, version: 1, versionNonce: 1, customData: { ideaNote: "Notiz B", ideaSource: "chatgpt", ideaTags: ["x"] } },
      { id: "t2", type: "text", text: "gelöscht", isDeleted: true, version: 1, versionNonce: 1 },
    ] as never;
    c.skeleton = [{ type: "text", text: "Idee C" }, { type: "rectangle", label: { text: "Idee D" } }] as never;
    const ideas = ideasFromInbox(c);
    expect(ideas.map((i) => i.text)).toEqual(["Idee A", "Nexus > Idee B", "Idee C", "Idee D"]);
    expect(ideas[1]).toMatchObject({ note: "Notiz B", source: "chatgpt", tags: ["x"] });
    expect(ideas[0].note).toBeUndefined();
  });

  it("Gliederung für KIs", () => {
    const { map } = addIdeas(base(), [{ text: "Nexus > App-Store", note: "später" }], NOW);
    expect(vaultOutline(map)).toContain("- App-Store — später");
  });
});

import { addIdeaLink, allTags, backlinks, collections, dailyNote, dailyTitle, editNode, importSources, mindmapsIn, newNote, parseAddLink, recent, searchVault } from "../src/core/vault.ts";
import { renderMarkdown, wikilinkQuery } from "../src/core/markdown.ts";

describe("Vault ohne Obsidian: Notizbuch", () => {
  it("editNode legt alte Notiz in den Verlauf (max. 5) und setzt updated", () => {
    let m = addIdeas(base(), [{ text: "Nexus > Idee X", note: "v0" }], NOW).map;
    const id = m.nodes.find((n) => n.label === "Idee X")!.id;
    for (let i = 1; i <= 7; i++) m = editNode(m, id, { note: `v${i}` }, `2026-12-16T10:0${i}:00.000Z`);
    const n = m.nodes.find((x) => x.id === id)!;
    expect(n.note).toBe("v7");
    expect(n.history!.map((h) => h.note)).toEqual(["v6", "v5", "v4", "v3", "v2"]);
    expect(n.updated).toBe("2026-12-16T10:07:00.000Z");
    expect(editNode(m, id, { pinned: true }).nodes.find((x) => x.id === id)!.history).toHaveLength(5);
  });

  it("Notizen mit Vorlage und Tagesnotiz (einmal pro Tag)", () => {
    const r = newNote(base(), "Raveanation Planung", { template: "projekt", parent: base().nodes.find((n) => n.label === "Musik")!.id, now: NOW });
    const n = r.map.nodes.find((x) => x.id === r.id)!;
    expect(n.label).toBe("Raveanation Planung");
    expect(n.note).toContain("## Aufgaben");
    const d = new Date("2026-12-16T09:00:00Z");
    const a = dailyNote(base(), d);
    const b = dailyNote(a.map, d);
    expect(b.id).toBe(a.id);
    expect(a.map.nodes.find((x) => x.id === a.id)!.label).toBe(dailyTitle(d));
    expect(parentLabel(a.map, dailyTitle(d))).toBe("Tagesnotizen");
  });

  it("Rückverweise, Suche, Schlagwörter, Sammlungen, Verlauf", () => {
    const m = addIdeas(base(), [
      { text: "Schule > Referat", note: "Quelle siehe [[KI-Netz]] #wichtig" },
      { text: "Musik > Playlist #wichtig" },
    ], NOW).map;
    const ki = m.nodes.find((n) => n.label === "KI-Netz")!;
    expect(backlinks(m, ki.id).map((n) => n.label)).toEqual(["Referat"]);
    expect(searchVault(m, "ki")[0].label).toBe("KI-Netz");
    expect(searchVault(m, "quelle").map((n) => n.label)).toEqual(["Referat"]);
    expect(searchVault(m, "#wich").length).toBe(1);
    expect(allTags(m)[0]).toEqual({ tag: "wichtig", count: 1 });
    expect(collections(m).map((c) => c.node.label)).toContain("Schule");
    expect(recent(m).length).toBeGreaterThan(0);
  });
});

describe("Vault ohne Obsidian: Markdown", () => {
  it("rendert Überschriften, Listen, Aufgaben, Links, Wikilinks und Schlagwörter", () => {
    const html = renderMarkdown("# Titel\n- a **fett**\n- [x] fertig\nText [[KI-Netz]] und [[Fehlt]] #tag https://example.org", { exists: (t) => t === "KI-Netz" });
    expect(html).toContain("<h2>Titel</h2>");
    expect(html).toContain("<strong>fett</strong>");
    expect(html).toContain('class="md-task is-done"');
    expect(html).toContain('data-wikilink="KI-Netz"');
    expect(html).toContain('md-wikilink is-missing" data-wikilink="Fehlt"');
    expect(html).toContain('data-tag="tag"');
    expect(html).toContain('<a href="https://example.org"');
  });

  it("lässt kein HTML und keine javascript:-Links durch", () => {
    const html = renderMarkdown('<img src=x onerror=alert(1)> [x](javascript:alert(1)) `<b>`\n```\n<script>\n```');
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain('href="javascript');
    expect(html).toContain("&lt;img");
  });

  it("erkennt [[ für Vorschläge", () => {
    expect(wikilinkQuery("Hallo [[KI-N")).toBe("KI-N");
    expect(wikilinkQuery("Hallo [[KI]] x")).toBeNull();
  });
});

describe("Vault ohne Obsidian: automatisch eintragen", () => {
  it("übernimmt Nexus-Projekte, Übergaben und Mindmaps nur einmal und zieht den Status nach", () => {
    const other = mindMapFromOutline("Sommerfest\n- Essen\n  - Grillen", "m-x");
    const raw = skeletonToRaw(toSkeleton(mindMapToDiagram(other)) as never);
    const mindmaps = mindmapsIn(raw).map((map) => ({ docId: "d1", title: "Fest", map }));
    expect(mindmaps).toHaveLength(1);
    const src = {
      projects: [{ id: "p1", name: "Raveanation" }],
      handoffs: [{ id: "h1", project: "Nexus", task: "Login bauen\nDetails", done: "Formular", next: "Tests", status: "offen", from_agent: "claude" }],
      mindmaps,
    };
    const a = importSources(base(), src, NOW);
    expect(a.added).toBe(1 + 1 + 3);
    expect(parentLabel(a.map, "Raveanation")).toBe("Nexus-Projekte");
    expect(parentLabel(a.map, "Grillen")).toBe("Essen");
    expect(a.map.nodes.find((n) => n.label === "Login bauen")!.note).toContain("**Als Nächstes:** Tests");
    const b = importSources(a.map, { ...src, handoffs: [{ ...src.handoffs[0], status: "erledigt" }] }, NOW);
    expect(b.added).toBe(0);
    expect(b.updated).toBe(1);
    expect(b.map.nodes.find((n) => n.label === "Login bauen")!.status).toBe("erledigt");
    // überlebt Speichern/Lesen (Herkunft bleibt → keine Doppelten)
    const back = vaultFromElements(skeletonToRaw(toSkeleton(mindMapToDiagram(b.map)) as never))!;
    expect(importSources(back, src, NOW).added).toBe(0);
  });

  it("Link zum Hinzufügen", () => {
    const url = addIdeaLink("https://x.y/draw/#/", { text: "Neue Idee & mehr", note: "n", from: "nexus" });
    expect(url).toMatch(/^https:\/\/x\.y\/draw\/#\/vault\?add=/);
    expect(parseAddLink(url.slice(url.indexOf("#")))).toEqual({ text: "Neue Idee & mehr", note: "n", source: "nexus" });
    expect(parseAddLink("#/vault")).toBeNull();
  });
});

describe("Schlagwörter beim Eintippen", () => {
  it("#tag wird Schlagwort und verschwindet aus dem Titel", async () => {
    const { mindMapFromOutline } = await import("../src/core/mindmap.ts");
    const { addIdeas: add } = await import("../src/core/vault.ts");
    const m = mindMapFromOutline("Meine Ideen");
    const r = add(m, [{ text: "Musik > Gitarre üben #übung #abends" }]);
    const n = r.map.nodes.find((x) => x.label === "Gitarre üben");
    expect(n?.tags).toEqual(["übung", "abends"]);
    expect(r.map.nodes.some((x) => x.label.includes("#"))).toBe(false);
  });
});
