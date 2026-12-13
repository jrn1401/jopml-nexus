import { test, expect, type Page, type CDPSession } from "@playwright/test";
import { newDrawing, elements, tool, type El } from "./helpers.ts";

// Läuft im Projekt „ipad“ (Touch-Gerät). Stift und Finger werden über das Chrome-DevTools-Protokoll
// als echte Pointer-Events mit pointerType "pen" bzw. "touch" erzeugt.
const live = (els: El[]) => els.filter((e) => !e.isDeleted);

async function pen(cdp: CDPSession, pts: [number, number][]) {
  const send = (type: string, [x, y]: [number, number], buttons = 1) =>
    cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1, pointerType: "pen", force: 0.6 } as never);
  await send("mouseMoved", pts[0], 0);
  await send("mousePressed", pts[0]);
  for (const p of pts.slice(1)) await send("mouseMoved", p);
  await send("mouseReleased", pts[pts.length - 1], 0);
}

async function finger(cdp: CDPSession, pts: [number, number][]) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pts[0][0], y: pts[0][1], id: 1 }] });
  for (const p of pts.slice(1)) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: p[0], y: p[1], id: 1 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function pinch(cdp: CDPSession, c: [number, number], from: number, to: number) {
  const pts = (d: number) => [{ x: c[0] - d, y: c[1], id: 1 }, { x: c[0] + d, y: c[1], id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(from) });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(from + ((to - from) * i) / 10) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

const wave = (x: number, y: number, n = 20): [number, number][] => Array.from({ length: n }, (_, i) => [x + i * 10, y + Math.sin(i / 2) * 25]);
const appState = (page: Page) => page.evaluate(() => {
  const s = (window.__ds!.api as { getAppState(): { penMode: boolean; penDetected: boolean; zoom: { value: number } } }).getAppState();
  return { penMode: s.penMode, penDetected: s.penDetected, zoom: s.zoom.value };
});

test("Apple Pencil zeichnet genau einen Strich mit Druck; danach zeichnet der Finger nicht mehr (Handballen-Schutz)", async ({ page }) => {
  await newDrawing(page);
  const cdp = await page.context().newCDPSession(page);
  await tool(page, "freedraw");
  await pen(cdp, wave(300, 300));
  let els = live(await elements(page));
  expect(els).toHaveLength(1);
  expect(els[0].type).toBe("freedraw");
  expect((els[0] as El & { simulatePressure: boolean }).simulatePressure).toBe(false);
  const st = await appState(page);
  expect(st.penDetected).toBe(true);
  expect(st.penMode).toBe(true);

  // Finger/Handballen auf der Fläche: kein neuer Strich
  await finger(cdp, wave(300, 500));
  els = live(await elements(page));
  expect(els).toHaveLength(1);
});

test("Finger zeichnet ohne Stift genau einen Strich (keine doppelte Eingabe)", async ({ page }) => {
  await newDrawing(page);
  const cdp = await page.context().newCDPSession(page);
  await tool(page, "freedraw");
  await finger(cdp, wave(300, 300));
  const els = live(await elements(page));
  expect(els).toHaveLength(1);
  expect(els[0].type).toBe("freedraw");
});

test("Zwei Finger zoomen, ohne etwas zu zeichnen", async ({ page }) => {
  await newDrawing(page);
  const cdp = await page.context().newCDPSession(page);
  await tool(page, "freedraw");
  const before = (await appState(page)).zoom;
  await pinch(cdp, [600, 400], 60, 200);
  const after = (await appState(page)).zoom;
  expect(after).toBeGreaterThan(before * 1.3);
  expect(live(await elements(page))).toHaveLength(0);
});

test("Seite selbst zoomt bei Gesten nicht mit (Safari-Schutz)", async ({ page }) => {
  await newDrawing(page);
  const vp = await page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "");
  expect(vp).toContain("user-scalable=no");
  const ta = await page.locator(".ds-canvas").evaluate((el) => getComputedStyle(el).touchAction);
  expect(ta).toBe("none");
});
