import { test, expect } from "@playwright/test";
import { newDrawing, elements, tool, drag, type El } from "./helpers.ts";

const live = (els: El[]) => els.filter((e) => !e.isDeleted);
const nodes = (els: El[]) => live(els).filter((e) => typeof e.customData?.mindNode === "string");
const labelOf = (els: El[], shape: El) => {
  const t = shape.boundElements?.find((b) => b.type === "text");
  return (live(els).find((e) => e.id === t?.id)?.text ?? "").replace(/\n/g, " ");
};
const parentLabel = (els: El[], label: string) => {
  const ns = nodes(els);
  const n = ns.find((e) => labelOf(els, e) === label);
  if (!n) return undefined;
  const p = ns.find((e) => e.customData!.mindNode === n.customData!.mindParent);
  return p ? labelOf(els, p) : null;
};

test.describe("Mindmap-Eingabe", () => {
  test("Begriffe eintippen: landen automatisch am passenden Ast", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Weitere Werkzeuge" }).click();
    await page.getByRole("menuitem", { name: "Mindmap-Eingabe" }).click();
    const panel = page.getByRole("region", { name: "Mindmap-Eingabe" });
    await expect(panel).toBeVisible();
    await panel.getByLabel("Thema der Mitte").fill("Sommerfest");
    const field = panel.getByLabel("Begriff eingeben");
    await field.fill("Essen");
    await field.press("Enter");
    await expect.poll(async () => nodes(await elements(page)).length).toBe(2);
    for (const term of ["Essen für Kinder", "Getränke bestellen", "Aufbau 14.06. 10:00", "Zelt 120 €", "Wer bringt Stühle?"]) {
      await field.fill(term);
      await field.press("Enter");
    }
    // Essen + Termine/Kosten/Fragen/Aufgaben-Gruppen + 5 Begriffe + Mitte
    await expect.poll(async () => nodes(await elements(page)).length).toBe(11);
    const els = await elements(page);
    expect(parentLabel(els, "Essen für Kinder")).toBe("Essen");
    expect(parentLabel(els, "Getränke bestellen")).toBe("Aufgaben");
    expect(parentLabel(els, "Aufbau 14.06. 10:00")).toBe("Termine");
    expect(parentLabel(els, "Zelt 120 €")).toBe("Kosten");
    expect(parentLabel(els, "Wer bringt Stühle?")).toBe("Fragen");
    expect(parentLabel(els, "Termine")).toBe("Sommerfest");
    // Verbindungen haften an den Knoten
    const arrows = live(els).filter((e) => e.type === "arrow");
    expect(arrows).toHaveLength(10);
    expect(arrows.every((a) => a.startBinding && a.endBinding)).toBe(true);
    await expect(panel.locator(".ds-mm-log li").first()).toContainText("Wer bringt Stühle?");
    // gezielt einordnen und mehrere Zeilen auf einmal
    await field.fill("Deko > Lichterketten\nDeko: Luftballons");
    await panel.getByRole("button", { name: "Einfügen" }).click();
    await expect.poll(async () => parentLabel(await elements(page), "Luftballons")).toBe("Deko");
    expect(nodes(await elements(page)).filter((e) => labelOf(live(els), e) === "Deko").length).toBeLessThanOrEqual(1);
    // ein Rückgängig-Schritt entfernt die letzte Einfügung wieder
    await page.getByRole("button", { name: /Rückgängig/ }).click();
    await expect.poll(async () => parentLabel(await elements(page), "Luftballons")).toBeUndefined();
    await page.screenshot({ path: "test-results/mindmap.png" });
  });

  test("Vorlage „Mindmap“ lässt sich über die Eingabe erweitern, Text-Änderungen bleiben", async ({ page }) => {
    await newDrawing(page);
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Vorlage: Mindmap");
    await page.keyboard.press("Enter");
    await expect.poll(async () => nodes(await elements(page)).length).toBe(11);
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Mindmap: Begriffe");
    await page.keyboard.press("Enter");
    const panel = page.getByRole("region", { name: "Mindmap-Eingabe" });
    await expect(panel.getByLabel("Mindmap", { exact: true })).toContainText("Projektidee");
    const field = panel.getByLabel("Begriff eingeben");
    await field.fill("Zielgruppe Jugendliche");
    await field.press("Enter");
    await expect.poll(async () => parentLabel(await elements(page), "Zielgruppe Jugendliche")).toBe("Zielgruppe");
    await field.fill("Risiken > Wetter");
    await field.press("Enter");
    await expect.poll(async () => parentLabel(await elements(page), "Wetter")).toBe("Risiken");
    // Text von Hand ändern: bleibt beim nächsten Einfügen erhalten und zählt für die Einordnung
    await page.evaluate(() => {
      const api = window.__ds!.api as { getSceneElementsIncludingDeleted(): Record<string, unknown>[]; updateScene(x: unknown): void };
      const all = api.getSceneElementsIncludingDeleted();
      api.updateScene({ elements: all.map((e) => (e.type === "text" && e.text === "Technik" && !e.isDeleted ? { ...e, text: "Technik & Server", originalText: "Technik & Server", version: (e.version as number) + 1, versionNonce: 7 } : e)) });
    });
    await field.fill("Server mieten");
    await field.press("Enter");
    await expect.poll(async () => parentLabel(await elements(page), "Server mieten")).toBe("Technik & Server");
    await panel.getByRole("button", { name: "Mindmap-Eingabe schließen" }).click();
    await expect(panel).toHaveCount(0);
  });
});

test.describe("Overlays und Farben", () => {
  test("Overlay-Vorlagen und -Komponenten fügen dunkle, bearbeitbare Bausteine ein", async ({ page }) => {
    await newDrawing(page);
    await page.keyboard.press("Control+k");
    await page.keyboard.type("Vorlage: Status-Display");
    await page.keyboard.press("Enter");
    await expect.poll(async () => live(await elements(page)).length).toBeGreaterThan(60);
    const els = live(await elements(page));
    expect(els.some((e) => e.type === "text" && e.text === "Arbeitet")).toBe(true);
    expect(els.some((e) => e.type === "line")).toBe(true); // Ring als Bogen
    expect(els.some((e) => e.backgroundColor === "#0d0e11")).toBe(true);
    // Hinweis auf den dunklen Canvas mit Umschalter
    const theme = () => page.evaluate(() => (window.__ds!.api as { getAppState(): { theme: string } }).getAppState().theme);
    if ((await theme()) === "dark") {
      await page.getByRole("button", { name: "Heller Canvas" }).click();
      await expect.poll(theme).toBe("light");
    }
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Alles einpassen (Umschalt+1)" }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: "test-results/status-display.png" });

    await page.getByRole("button", { name: "Weitere Werkzeuge" }).click();
    await page.getByRole("menuitem", { name: "Komponenten" }).click();
    await page.getByLabel("Komponente suchen").fill("overlay");
    await expect(page.getByRole("button", { name: "Fortschrittsring", exact: true })).toBeVisible();
    const before = live(await elements(page)).length;
    await page.getByRole("button", { name: "Fortschrittsring", exact: true }).click();
    await expect.poll(async () => live(await elements(page)).length).toBeGreaterThan(before);
  });

  test("Erweiterte Farbpalette färbt Fläche, Linie und Text der Auswahl", async ({ page }) => {
    await newDrawing(page);
    await tool(page, "rectangle"); await drag(page, [300, 220], [480, 320]);
    await page.keyboard.press("Enter"); await page.keyboard.type("Hallo"); await page.keyboard.press("Escape");
    const rect = () => elements(page).then((els) => live(els).find((e) => e.type === "rectangle")!);
    await tool(page, "selection");
    await page.mouse.click(310, 230);
    await expect.poll(async () => page.evaluate(() => Object.keys((window.__ds!.api as { getAppState(): { selectedElementIds: Record<string, boolean> } }).getAppState().selectedElementIds).length)).toBeGreaterThan(0);
    const side = page.locator(".ds-colors");
    await expect(side).toBeVisible();
    await side.getByRole("button", { name: "Farbe #00f5ff" }).click();
    await expect.poll(async () => (await rect()).backgroundColor).toBe("#00f5ff");
    await side.getByRole("radio", { name: "Linie" }).click();
    await side.getByRole("button", { name: "Farbe #7950f2" }).click();
    await expect.poll(async () => (await rect()).strokeColor).toBe("#7950f2");
    await side.getByRole("radio", { name: "Text" }).click();
    await side.getByLabel("Hex-Farbcode").fill("#123abc");
    await side.getByRole("button", { name: "Anwenden" }).click();
    await expect.poll(async () => live(await elements(page)).find((e) => e.type === "text")?.strokeColor).toBe("#123abc");
    expect((await rect()).strokeColor).toBe("#7950f2");
    await expect(side.locator(".ds-pal").first()).toContainText("Zuletzt");
  });
});
