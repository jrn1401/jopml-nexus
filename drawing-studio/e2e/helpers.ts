import { expect, type Page } from "@playwright/test";

export type El = { id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; groupIds: string[]; opacity: number; locked: boolean; text?: string; customData?: Record<string, unknown>; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null; points?: [number, number][]; boundElements?: { id: string; type: string }[] | null; frameId?: string | null; backgroundColor?: string; strokeColor?: string; containerId?: string | null };

export async function prepare(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("ds:e2e", "1");
    if (!localStorage.getItem("ds:prefs")) localStorage.setItem("ds:prefs", JSON.stringify({ onboardingDone: true }));
  });
}

export async function newDrawing(page: Page) {
  await prepare(page);
  await page.goto("./");
  await page.getByRole("button", { name: /Neue Zeichnung/ }).click();
  await waitEditor(page);
}

export async function waitEditor(page: Page) {
  await expect(page.locator(".ds-editor")).toBeVisible();
  await page.waitForFunction(() => !!window.__ds?.api);
  await page.locator("canvas.excalidraw__canvas.interactive").waitFor();
}

export function elements(page: Page): Promise<El[]> {
  return page.evaluate(() => (window.__ds!.api as { getSceneElements(): unknown[] }).getSceneElements().map((e) => JSON.parse(JSON.stringify(e)))) as Promise<El[]>;
}

/** Bildschirmkoordinaten (Seite) → Szenenkoordinaten und umgekehrt. */
export async function toScreen(page: Page, x: number, y: number) {
  return page.evaluate(([x, y]) => {
    const st = (window.__ds!.api as { getAppState(): { scrollX: number; scrollY: number; zoom: { value: number }; offsetLeft: number; offsetTop: number } }).getAppState();
    return { x: (x + st.scrollX) * st.zoom.value + st.offsetLeft, y: (y + st.scrollY) * st.zoom.value + st.offsetTop };
  }, [x, y] as const);
}

export async function tool(page: Page, id: string) {
  await page.locator(`.ds-rail [data-tool="${id}"]`).click();
}

export async function drag(page: Page, from: [number, number], to: [number, number], steps = 8) {
  await page.mouse.move(from[0], from[1]);
  await page.mouse.down();
  await page.mouse.move(to[0], to[1], { steps });
  await page.mouse.up();
}

/** Wartet, bis das automatische Speichern (IndexedDB) gelaufen ist. */
export async function waitSaved(page: Page) {
  await page.waitForTimeout(700);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}
