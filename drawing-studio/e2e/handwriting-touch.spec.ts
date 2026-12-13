import { test, expect, type Page, type CDPSession } from "@playwright/test";
import { prepare } from "./helpers.ts";

// Handballen-Schutz wie im Original: sobald der Pencil benutzt wurde, zeichnen Finger nicht mehr.
test.skip(({ hasTouch }) => !hasTouch, "nur auf Touch-Geräten");

const ink = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>(".ds-hw-pad canvas")!;
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (d[i] < 128) n++;
  return n;
});
async function pen(cdp: CDPSession, pts: [number, number][]) {
  const send = (type: string, [x, y]: [number, number], buttons = 1) =>
    cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1, pointerType: "pen", force: 0.8 } as never);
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
const wave = (x: number, y: number): [number, number][] => Array.from({ length: 16 }, (_, i) => [x + i * 9, y + Math.sin(i / 2) * 18]);

test("Schreibprobe: Finger zeichnet, nach dem Pencil wird die Hand ignoriert", async ({ page }) => {
  await prepare(page);
  await page.goto("./#/schreibprobe");
  await expect(page.locator(".ds-hw")).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const box = (await page.locator(".ds-hw-pad canvas").boundingBox())!;
  await finger(cdp, wave(box.x + 60, box.y + 80));
  await expect.poll(() => ink(page)).toBeGreaterThan(3);
  await page.getByRole("button", { name: "Seite leeren" }).click();
  await expect.poll(() => ink(page)).toBe(0);
  await pen(cdp, wave(box.x + 60, box.y + 160));
  await expect.poll(() => ink(page)).toBeGreaterThan(3);
  const afterPen = await ink(page);
  await finger(cdp, wave(box.x + 60, box.y + 300));
  await page.waitForTimeout(200);
  expect(await ink(page)).toBe(afterPen);
});
