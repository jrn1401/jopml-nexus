import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { newDrawing, elements, tool, drag, waitSaved, waitEditor, prepare, type El } from "./helpers.ts";

const live = (els: El[]) => els.filter((e) => !e.isDeleted);

async function sample(page: Page) {
  await page.getByRole("button", { name: "Mehr" }).click();
  await page.getByRole("menuitem", { name: "Diagramm aus Text" }).click();
  await page.getByLabel("Diagramm als Text").fill("Start -> {Eingeloggt?}\n{Eingeloggt?} -> Dashboard : ja\n{Eingeloggt?} -> Login : nein");
  await page.getByRole("button", { name: "Einfügen" }).click();
  await expect(page.locator(".ds-modal")).toHaveCount(0);
}

async function exportFile(page: Page, label: RegExp) {
  await page.getByRole("button", { name: "Export" }).click();
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: label }).click()]);
  const path = await dl.path();
  await page.keyboard.press("Escape");
  return { name: dl.suggestedFilename(), data: readFileSync(path!) };
}

test.describe("Export", () => {
  test("PNG, SVG und PDF sind gültige Dateien", async ({ page }) => {
    await newDrawing(page);
    await sample(page);
    const png = await exportFile(page, /^PNG/);
    expect(png.name).toMatch(/\.png$/);
    expect(png.data.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const svg = await exportFile(page, /^SVG Vektor/);
    expect(svg.name).toMatch(/\.svg$/);
    const s = svg.data.toString("utf8");
    expect(s).toContain("<svg");
    expect(s).toContain("Dashboard");
    const pdf = await exportFile(page, /^PDF/);
    expect(pdf.name).toMatch(/\.pdf$/);
    expect(pdf.data.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.data.toString("latin1")).toContain("%%EOF");
  });

  test("Strukturiertes Format für Claude enthält Elemente, Verbindungen und Beschriftungen", async ({ page }) => {
    await newDrawing(page);
    await sample(page);
    const f = await exportFile(page, /nexus-diagram\.json/);
    const d = JSON.parse(f.data.toString("utf8"));
    expect(d.format).toBe("nexus-diagram");
    expect(d.version).toBe(1);
    const labels = d.elements.map((e: { label?: string }) => e.label);
    expect(labels).toEqual(expect.arrayContaining(["Start", "Eingeloggt?", "Dashboard", "Login"]));
    expect(d.elements.find((e: { label?: string }) => e.label === "Eingeloggt?").type).toBe("diamond");
    expect(d.connections).toHaveLength(3);
    expect(d.connections.map((c: { label?: string }) => c.label).filter(Boolean).sort()).toEqual(["ja", "nein"]);
    expect(d.summary.outline).toContain("Start");
    const md = await exportFile(page, /^Markdown/);
    expect(md.data.toString("utf8")).toContain("```json");
  });

  test("„Für Claude kopieren“ legt Gliederung und JSON in die Zwischenablage", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await newDrawing(page);
    await sample(page);
    await page.getByRole("button", { name: "Export" }).click();
    await page.getByRole("button", { name: /Für Claude kopieren/ }).click();
    await expect(page.locator(".ds-toast")).toContainText("Für Claude kopiert");
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("nexus-diagram");
    expect(text).toContain("Dashboard");
  });
});

test.describe("Import", () => {
  test(".nexusdraw exportieren und wieder importieren ergibt dieselbe Zeichnung", async ({ page }) => {
    await newDrawing(page);
    await sample(page);
    await waitSaved(page);
    const before = live(await elements(page));
    const f = await exportFile(page, /^\.nexusdraw/);
    expect(f.name).toMatch(/\.nexusdraw$/);
    await page.getByRole("button", { name: "Zur Übersicht" }).click();
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: /Importieren/ }).click()]);
    await chooser.setFiles({ name: "import-test.nexusdraw", mimeType: "application/json", buffer: f.data });
    await waitEditor(page);
    const after = live(await elements(page));
    expect(after.length).toBe(before.length);
    expect(after.filter((e) => e.type === "arrow").every((a) => a.startBinding && a.endBinding)).toBe(true);
  });

  test("nexus-diagram-JSON von Claude wird zu bearbeitbaren Formen", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.getByRole("menuitem", { name: "Diagramm aus Text" }).click();
    await page.getByRole("radio", { name: "JSON von Claude" }).click();
    await page.getByLabel("JSON").fill(JSON.stringify({
      format: "nexus-diagram", version: 1,
      elements: [{ id: "a", type: "rectangle", label: "Client" }, { id: "b", type: "ellipse", label: "API" }, { id: "c", type: "rectangle", label: "DB" }],
      connections: [{ from: "a", to: "b", label: "HTTPS" }, { from: "b", to: "c" }],
    }));
    await page.getByRole("button", { name: "Einfügen" }).click();
    await expect(page.locator(".ds-modal")).toHaveCount(0);
    const els = live(await elements(page));
    expect(els.filter((e) => e.type === "arrow")).toHaveLength(2);
    expect(els.some((e) => e.type === "text" && e.text === "HTTPS")).toBe(true);
  });

  test("Ungültiges JSON zeigt eine verständliche Fehlermeldung", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.getByRole("menuitem", { name: "Diagramm aus Text" }).click();
    await page.getByRole("radio", { name: "JSON von Claude" }).click();
    await page.getByLabel("JSON").fill('{"format":"nexus-diagram","version":1,"elements":[{"id":"a","type":"stern"}]}');
    await page.getByRole("button", { name: "Einfügen" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(live(await elements(page))).toHaveLength(0);
  });

  test("Mermaid-Flussdiagramm wird lokal umgewandelt", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("button", { name: "Mehr" }).click();
    await page.getByRole("menuitem", { name: "Diagramm aus Text" }).click();
    await page.getByRole("radio", { name: "Mermaid" }).click();
    await page.getByRole("button", { name: "Einfügen" }).click();
    await expect(page.locator(".ds-modal")).toHaveCount(0, { timeout: 20_000 });
    const els = live(await elements(page));
    expect(els.filter((e) => e.type === "arrow").length).toBeGreaterThanOrEqual(4);
    expect(els.some((e) => e.type === "diamond")).toBe(true);
  });
});

test.describe("Offline", () => {
  test("App startet offline aus dem Service Worker und speichert weiter lokal", async ({ page, context }) => {
    await prepare(page);
    await page.goto("./");
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.getByRole("button", { name: /Neue Zeichnung/ }).click();
    await waitEditor(page);
    await context.setOffline(true);
    await tool(page, "rectangle"); await drag(page, [300, 200], [420, 300]);
    await waitSaved(page);
    await page.reload();
    await waitEditor(page);
    expect(live(await elements(page))).toHaveLength(1);
    await page.getByRole("button", { name: "Zur Übersicht" }).click();
    await page.getByRole("button", { name: /Neue Zeichnung/ }).click();
    await waitEditor(page);
    await context.setOffline(false);
  });
});

test.describe("Befehle und Ansicht", () => {
  test("Befehlsmenü (Strg+K) findet und führt Befehle aus", async ({ page }) => {
    await newDrawing(page);
    await page.keyboard.press("Control+k");
    await page.getByLabel("Befehl suchen").fill("raster");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => (window.__ds!.api as { getAppState(): { gridModeEnabled: boolean } }).getAppState().gridModeEnabled)).toBe(true);
  });

  test("Seiten anlegen und präsentieren", async ({ page }) => {
    await newDrawing(page);
    await page.getByRole("radio", { name: "Seiten" }).click();
    await page.getByRole("button", { name: "Querformat" }).click();
    await page.getByRole("button", { name: "Handy" }).click();
    const frames = live(await elements(page)).filter((e) => e.type === "frame");
    expect(frames).toHaveLength(2);
    await page.keyboard.press("Alt+p");
    await expect(page.locator(".ds-present-bar")).toContainText("1 / 2");
    await page.getByRole("button", { name: "Weiter" }).click();
    await expect(page.locator(".ds-present-bar")).toContainText("2 / 2");
    await page.keyboard.press("Escape");
    await expect(page.locator(".ds-present-bar")).toHaveCount(0);
    await expect(page.locator(".ds-top")).toBeVisible();
  });

  test("Tastenkürzel-Übersicht und Teilen ohne Anmeldung", async ({ page }) => {
    await newDrawing(page);
    await page.locator("canvas.excalidraw__canvas.interactive").click({ position: { x: 500, y: 500 } });
    await page.keyboard.press("?");
    await expect(page.getByRole("dialog", { name: "Tastenkürzel" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Teilen" }).click();
    await expect(page.getByRole("dialog", { name: /Teilen/ })).toContainText(/anmelden/i);
  });
});
