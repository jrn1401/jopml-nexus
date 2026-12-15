import { describe, expect, it } from "vitest";
import { PROMPTS, allPages, claudeExport, newPage, pageSvg, sanitizeSession, sessionElements, sessionHtml, strokeWidth, type HwSession } from "../src/core/handwriting.ts";

const page = (text: string, strokes: [number, number, number][][], pen = true) => ({ id: text, type: "Wörter", text, created: "2026-12-13T00:00:00Z", aspect: 1.5, strokes: strokes.map((pts) => ({ pen, pts })) });

describe("Schreibprobe", () => {
  it("zieht Aufgaben aus den vier Arten wie im Original", () => {
    expect(Object.keys(PROMPTS)).toEqual(["Buchstaben", "Zahlen", "Wörter", "Sätze"]);
    const seq = [0.99, 0.5, 0.99]; // Art, ID, Text
    const p = newPage(() => seq.shift() ?? 0);
    expect(p.type).toBe("Sätze");
    expect(p.text).toBe(PROMPTS.Sätze[PROMPTS.Sätze.length - 1]);
    expect(p.strokes).toEqual([]);
  });

  it("Strichbreite: Pencil mit Druck, Finger fest", () => {
    expect(strokeWidth(false, 1)).toBe(2.2);
    expect(strokeWidth(true, 1)).toBeCloseTo(4);
    expect(strokeWidth(true, 0)).toBeCloseTo(1.2 + 0.5 * 2.8); // 0 = kein Druckwert → Mittelwert
    expect(strokeWidth(true, 0.01)).toBeCloseTo(1.2 + 0.05 * 2.8);
  });

  it("leere aktuelle Seite zählt nicht, gespeicherter Stand wird bereinigt", () => {
    const s: HwSession = { pages: [page("a", [[[0.1, 0.1, 0.5]]])], cur: page("b", []) };
    expect(allPages(s)).toHaveLength(1);
    const clean = sanitizeSession({ pages: [page("x", [[[0.1, 0.2, 0.3]], []] as never), { kaputt: true }], cur: "nein", docId: 5 });
    expect(clean.pages).toHaveLength(1);
    expect(clean.pages[0].strokes).toHaveLength(1);
    expect(clean.cur).toBeNull();
    expect(clean.docId).toBeNull();
    expect(sanitizeSession(null)).toEqual({ pages: [], cur: null, docId: null });
  });

  it("Export für Claude enthält Aufgabe, Art und Striche", () => {
    const s: HwSession = { pages: [page("Schule", [[[0.123456, 0.5, 0.42], [0.2, 0.6, 0.5]]])], cur: page("exam", [[[0.3, 0.3, 0.9]]], false) };
    const d = claudeExport(s);
    expect(d.format).toBe("nexus-handschrift");
    expect(d.seiten.map((x) => x.text)).toEqual(["Schule", "exam"]);
    expect(d.seiten[0].striche[0].punkte[0]).toEqual([0.1235, 0.5, 0.42]);
    expect(d.seiten[1].striche[0].pen).toBe(false);
  });

  it("SVG und HTML enthalten die Striche, Text wird maskiert", () => {
    const p = page("<b>", [[[0, 0, 0.5], [1, 1, 0.5]], [[0.5, 0.5, 0.5]]]);
    const svg = pageSvg(p, 600);
    expect(svg).toContain('viewBox="0 0 600 400"');
    expect(svg).toContain("<line");
    expect(svg).toContain("<circle");
    const html = sessionHtml({ pages: [p], cur: null });
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("als Zeichnung: je Seite ein Rahmen, Aufgabe als Text, Striche mit Druck im Rahmen", () => {
    const s: HwSession = { pages: [page("Schule", [[[0.1, 0.1, 0.3], [0.2, 0.3, 0.6]], [[0.5, 0.5, 0.7]]])], cur: page("exam", [[[0.3, 0.3, 0.5], [0.4, 0.4, 0.5]]], false) };
    const els = sessionElements(s, 900);
    const frames = els.filter((e) => e.type === "frame");
    const draws = els.filter((e) => e.type === "freedraw");
    expect(frames).toHaveLength(2);
    expect(els.filter((e) => e.type === "text")).toHaveLength(2);
    expect(draws).toHaveLength(3);
    expect(draws[0].frameId).toBe(frames[0].id);
    expect(draws[2].frameId).toBe(frames[1].id);
    expect(draws[0].pressures).toEqual([0.3, 0.6]);
    expect((draws[1].points as number[][]).length).toBe((draws[1].pressures as number[]).length);
    expect(draws[2].simulatePressure).toBe(true);
    expect(frames[0].width).toBe(900);
    expect(frames[0].height).toBe(600);
    expect((frames[1].y as number)).toBeGreaterThan((frames[0].y as number) + 600);
    expect(new Set(els.map((e) => e.id)).size).toBe(els.length);
  });
});
