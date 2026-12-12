import { test, expect } from "@playwright/test";
import { newDrawing, prepare } from "./helpers.ts";

// Läuft für Desktop, iPad quer/hoch und Handy (siehe playwright.config.ts).
test("Übersicht passt in die Breite", async ({ page }) => {
  await prepare(page);
  await page.goto("./");
  await expect(page.getByRole("button", { name: /Neue Zeichnung/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Editor: Kopfleiste und Werkzeuge vollständig sichtbar, Eigenschaften erreichbar", async ({ page }) => {
  await newDrawing(page);
  const vw = page.viewportSize()!.width;
  const boxes = await page.locator(".ds-top > *:visible").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width }; }));
  for (const b of boxes) { expect(b.l).toBeGreaterThanOrEqual(0); expect(b.r).toBeLessThanOrEqual(vw + 0.5); }
  for (const name of ["Export", "Teilen", "Mehr", "Eigenschaften-Leiste"]) await expect(page.getByRole("button", { name, exact: true })).toBeInViewport();
  await expect(page.locator('.ds-rail [data-tool="freedraw"]')).toBeInViewport();
  await expect(page.locator('.ds-rail [data-tool="image"]')).toBeInViewport();
  // Excalidraws eigene Werkzeugleiste ist durch unsere ersetzt
  await expect(page.locator(".excalidraw .App-toolbar").first()).toBeHidden();
  const panel = page.getByRole("button", { name: "Eigenschaften-Leiste" });
  if (!(await page.locator(".ds-insp").isVisible())) await panel.click();
  await expect(page.locator(".ds-insp")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Ebenen" })).toBeInViewport();
});
