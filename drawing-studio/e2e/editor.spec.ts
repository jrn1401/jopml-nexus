import { test, expect } from "@playwright/test";
import { newDrawing, elements, tool, drag, waitSaved, waitEditor, type El } from "./helpers.ts";

const live = (els: El[]) => els.filter((e) => !e.isDeleted);

test.describe("Zeichnen und Formen", () => {
  test("Freihand mit der Maus erzeugt genau einen Strich", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "freedraw");
    await page.mouse.move(400, 400);
    await page.mouse.down();
    for (let i = 0; i < 25; i++) await page.mouse.move(400 + i * 12, 400 + Math.sin(i / 3) * 40);
    await page.mouse.up();
    const els = live(await elements(page));
    expect(els).toHaveLength(1);
    expect(els[0].type).toBe("freedraw");
    expect(els[0].points!.length).toBeGreaterThan(10);
  });

  test("Rechteck, Ellipse, Text, Haftnotiz und Dreieck", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 200], [460, 300]);
    await tool(page, "ellipse"); await drag(page, [600, 200], [760, 300]);
    await tool(page, "text"); await page.mouse.click(400, 500); await page.keyboard.type("Hallo Nexus"); await page.keyboard.press("Escape");
    await tool(page, "sticky");
    await page.locator('.ds-rail button[aria-label="Weitere Werkzeuge"]').click();
    await page.getByRole("menuitem", { name: /Dreieck/ }).click();
    const els = live(await elements(page));
    const types = els.map((e) => e.type);
    expect(types).toContain("rectangle");
    expect(types).toContain("ellipse");
    expect(els.some((e) => e.type === "text" && e.text === "Hallo Nexus")).toBe(true);
    expect(els.some((e) => e.customData?.nexusKind === "sticky-note")).toBe(true);
    expect(els.some((e) => e.customData?.nexusKind === "triangle")).toBe(true);
  });

  test("Raute und Doppelpfeil aus dem Menü „Mehr“", async ({ page }) => {
    await newDrawing(page);
    await page.locator('.ds-rail button[aria-label="Weitere Werkzeuge"]').click();
    await page.getByRole("menuitem", { name: /Raute/ }).click();
    await drag(page, [300, 200], [420, 300]);
    await page.locator('.ds-rail button[aria-label="Weitere Werkzeuge"]').click();
    await page.getByRole("menuitem", { name: /Doppelpfeil/ }).click();
    await drag(page, [500, 400], [700, 400]);
    const els = live(await elements(page));
    expect(els.some((e) => e.type === "diamond")).toBe(true);
    const arrow = els.find((e) => e.type === "arrow") as El & { startArrowhead: string | null; endArrowhead: string | null };
    expect(arrow.startArrowhead).toBe("arrow");
    expect(arrow.endArrowhead).toBe("arrow");
  });
});

test.describe("Verbindungen", () => {
  test("Pfeil zwischen zwei Formen bleibt beim Verschieben verbunden", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 250], [450, 350]);
    await tool(page, "rectangle"); await drag(page, [700, 250], [850, 350]);
    await tool(page, "arrow"); await drag(page, [447, 300], [704, 300], 12);
    let els = live(await elements(page));
    const arrow = els.find((e) => e.type === "arrow")!;
    const [a, b] = els.filter((e) => e.type === "rectangle").sort((p, q) => p.x - q.x);
    expect(arrow.startBinding?.elementId).toBe(a.id);
    expect(arrow.endBinding?.elementId).toBe(b.id);
    const endBefore = arrow.x + arrow.points![arrow.points!.length - 1][0];

    // rechtes Rechteck um 200 px nach unten und 100 px nach rechts ziehen
    await tool(page, "selection");
    await page.keyboard.press("Escape");
    await drag(page, [775, 251], [875, 451], 10);
    els = live(await elements(page));
    const moved = els.find((e) => e.id === b.id)!;
    expect(moved.y - b.y).toBeGreaterThan(150);
    const arrow2 = els.find((e) => e.id === arrow.id)!;
    const end = [arrow2.x + arrow2.points![arrow2.points!.length - 1][0], arrow2.y + arrow2.points![arrow2.points!.length - 1][1]];
    expect(end[0]).toBeGreaterThan(endBefore + 50);
    expect(end[1]).toBeGreaterThan(moved.y - 20);
    expect(arrow2.endBinding?.elementId).toBe(b.id);
  });

  test("Auto-Layout ordnet verbundene Formen ohne Überlappung an, Pfeile wandern mit", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.getByRole("menuitem", { name: "Diagramm aus Text" }).click();
    await page.getByLabel("Diagramm als Text").fill("A -> B\nA -> C\nB -> D\nC -> D");
    await page.getByRole("button", { name: "Einfügen" }).click();
    await expect(page.locator(".ds-modal")).toHaveCount(0);
    let els = live(await elements(page));
    expect(els.filter((e) => e.type === "rectangle")).toHaveLength(4);
    const arrows = els.filter((e) => e.type === "arrow");
    expect(arrows).toHaveLength(4);
    expect(arrows.every((a) => a.startBinding && a.endBinding)).toBe(true);

    // Formen durcheinanderbringen, dann Auto-Layout per Tastenkürzel
    await page.evaluate(() => {
      const api = window.__ds!.api as { getSceneElements(): { id: string; type: string; x: number; y: number }[]; updateScene(o: unknown): void };
      const els = api.getSceneElements().map((e, i) => (e.type === "rectangle" ? { ...e, x: 100 + i * 3, y: 100 + i * 2 } : e));
      api.updateScene({ elements: els });
    });
    await page.locator("canvas.excalidraw__canvas.interactive").click({ position: { x: 900, y: 700 } });
    await page.keyboard.press("Alt+Shift+A");
    els = live(await elements(page));
    const rects = els.filter((e) => e.type === "rectangle");
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
      const p = rects[i], q = rects[j];
      const overlap = p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height;
      expect(overlap, `${i}/${j} überlappen`).toBe(false);
    }
    const byLabel = (t: string) => { const txt = els.find((e) => e.type === "text" && e.text === t)!; return rects.find((r) => r.boundElements?.some((b) => b.id === txt.id))!; };
    expect(byLabel("A").y).toBeLessThan(byLabel("B").y);
    expect(byLabel("B").y).toBeLessThan(byLabel("D").y);
    const arrowsAfter = els.filter((e) => e.type === "arrow");
    expect(arrowsAfter.every((a) => a.startBinding && a.endBinding)).toBe(true);
  });
});

test.describe("Auswahl, Gruppen, Verlauf", () => {
  test("Mehrfachauswahl, Gruppieren, Duplizieren, Rückgängig/Wiederholen", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 200], [400, 280]);
    await tool(page, "ellipse"); await drag(page, [500, 200], [600, 280]);
    await tool(page, "selection");
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+g");
    let els = live(await elements(page));
    expect(els.every((e) => e.groupIds.length === 1)).toBe(true);
    expect(new Set(els.map((e) => e.groupIds[0])).size).toBe(1);

    await page.keyboard.press("Control+d");
    els = live(await elements(page));
    expect(els).toHaveLength(4);

    await page.getByRole("button", { name: /Rückgängig/ }).click();
    expect(live(await elements(page))).toHaveLength(2);
    await page.getByRole("button", { name: /Wiederholen/ }).click();
    expect(live(await elements(page))).toHaveLength(4);

    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+Shift+g");
    els = live(await elements(page));
    expect(els.every((e) => e.groupIds.length === 0)).toBe(true);
  });

  test("Eigenschaften-Leiste: Position setzen und Sperren", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 200], [400, 280]);
    await expect(page.locator(".ds-insp-head")).toContainText("Rechteck");
    const x = page.locator(".ds-num", { hasText: "X" }).locator("input");
    await x.fill("1234");
    await x.press("Enter");
    let r = live(await elements(page))[0];
    expect(Math.round(r.x)).toBe(1234);
    await page.getByRole("button", { name: /^Sperren \(Strg/ }).click();
    r = live(await elements(page))[0];
    expect(r.locked).toBe(true);
  });

  test("Ebenen: ausblenden macht Elemente unsichtbar und gesperrt, einblenden stellt sie wieder her", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 200], [400, 280]);
    await page.getByRole("radio", { name: "Ebenen" }).click();
    await page.getByRole("button", { name: "Ausblenden", exact: true }).first().click();
    let r = live(await elements(page))[0];
    expect(r.opacity).toBe(0);
    expect(r.locked).toBe(true);
    await page.getByRole("button", { name: "Einblenden", exact: true }).first().click();
    r = live(await elements(page))[0];
    expect(r.opacity).toBe(100);
    expect(r.locked).toBe(false);
  });
});

test.describe("Speichern und Laden", () => {
  test("Zeichnung bleibt nach dem Neuladen erhalten und erscheint in der Übersicht", async ({ page }) => {
    await newDrawing(page);
    await page.getByLabel("Dokumentname").fill("Testplan Speichern");
    await page.getByLabel("Dokumentname").press("Enter");
    await tool(page, "rectangle"); await drag(page, [300, 200], [400, 280]);
    await tool(page, "ellipse"); await drag(page, [500, 200], [600, 280]);
    await waitSaved(page);
    const url = page.url();
    await page.reload();
    await waitEditor(page);
    expect(page.url()).toBe(url);
    expect(live(await elements(page))).toHaveLength(2);
    await expect(page.getByLabel("Dokumentname")).toHaveValue("Testplan Speichern");
    await page.getByRole("button", { name: "Zur Übersicht" }).click();
    await expect(page.locator(".ds-card-title", { hasText: "Testplan Speichern" })).toBeVisible();
    await page.getByLabel("Zeichnungen durchsuchen").fill("testplan");
    await expect(page.locator(".ds-card")).toHaveCount(1);
    await page.getByLabel("Zeichnungen durchsuchen").fill("gibtsnicht");
    await expect(page.locator(".ds-card")).toHaveCount(0);
  });

  test("Vorlage anlegen öffnet bearbeitbare Elemente", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Zur Übersicht" }).click();
    await page.getByRole("button", { name: /Aus Vorlage/ }).click();
    // jede Vorlage zeigt ein echtes Vorschaubild
    const thumbs = page.locator("img.ds-tpl-thumb");
    await expect(thumbs).toHaveCount(16);
    await expect.poll(() => thumbs.evaluateAll((a) => (a as HTMLImageElement[]).filter((i) => i.complete && i.naturalWidth > 0).length)).toBe(16);
    await page.screenshot({ path: "test-results/vorlagen.png" });
    await page.getByRole("button", { name: /Softwarearchitektur/ }).click();
    await waitEditor(page);
    const els = live(await elements(page));
    expect(els.filter((e) => e.type === "arrow").length).toBeGreaterThan(2);
    expect(els.filter((e) => e.type === "text").length).toBeGreaterThan(3);
  });

  test("Komponentenbibliothek fügt gruppierte, bearbeitbare Bausteine ein", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Weitere Werkzeuge" }).click();
    await page.getByRole("menuitem", { name: "Komponenten" }).click();
    await expect.poll(() => page.locator("img.ds-tpl-thumb").evaluateAll((a) => (a as HTMLImageElement[]).filter((i) => i.complete && i.naturalWidth > 0).length)).toBeGreaterThanOrEqual(42);
    await page.screenshot({ path: "test-results/komponenten.png" });
    await page.getByLabel("Komponente suchen").fill("daten");
    await expect(page.getByRole("button", { name: "Datenbank", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Dialog", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Datenbank", exact: true }).click();
    await expect.poll(async () => live(await elements(page)).length).toBeGreaterThanOrEqual(3);
    const first = live(await elements(page));
    const shapes = first.filter((e) => e.type !== "text");
    const groups = new Set(shapes.flatMap((e) => (e.groupIds as string[]) ?? []));
    expect(groups.size).toBe(1);
    expect(first.some((e) => e.type === "text" && e.text === "Datenbank")).toBe(true);
    // zweites Einfügen über das Befehlsmenü: eigene Gruppe
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Komponente");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Button", exact: true }).click();
    await expect.poll(async () => live(await elements(page)).length).toBeGreaterThan(first.length);
    const after = live(await elements(page));
    expect(after.some((e) => e.type === "text" && e.text === "Button")).toBe(true);
  });
});
