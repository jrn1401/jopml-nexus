import { test, expect, type Page } from "@playwright/test";
import { prepare, elements, waitEditor } from "./helpers.ts";

// Schreibprobe: wie das Artefakt „Schreibprobe – Aufgaben auf dem iPad“, eingebaut ins Drawing Studio.
const ink = (page: Page) => page.evaluate(() => {
  const c = document.querySelector<HTMLCanvasElement>(".ds-hw-pad canvas")!;
  const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let i = 0; i < d.length; i += 16) if (d[i] < 128) n++;
  return n;
});
async function write(page: Page, x: number, y: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 15; i++) await page.mouse.move(x + i * 8, y + Math.sin(i / 2) * 20);
  await page.mouse.up();
}

test("Schreibprobe: Aufgabe, schreiben, Rückgängig, neue Aufgabe, Speichern als Zeichnung, Export", async ({ page }) => {
  await prepare(page);
  await page.goto("./");
  await page.getByRole("button", { name: /Schreibprobe/ }).click();
  await expect(page.locator(".ds-hw")).toBeVisible();
  await expect(page.getByTestId("hw-type")).toHaveText(/^(Buchstaben|Zahlen|Wörter|Sätze)$/);
  await expect(page.getByTestId("hw-prompt")).not.toHaveText("…");
  await expect(page.getByText("Seite 1", { exact: true })).toBeVisible();

  const pad = (await page.locator(".ds-hw-pad canvas").boundingBox())!;
  await write(page, pad.x + 100, pad.y + 120);
  await expect.poll(() => ink(page)).toBeGreaterThan(5);
  const one = await ink(page);
  await write(page, pad.x + 100, pad.y + 260);
  await expect.poll(() => ink(page)).toBeGreaterThan(one);
  await page.getByRole("button", { name: "Rückgängig" }).click();
  await expect.poll(() => ink(page)).toBe(one);
  await page.getByRole("button", { name: "Seite leeren" }).click();
  await expect.poll(() => ink(page)).toBe(0);
  await write(page, pad.x + 150, pad.y + 150);
  const prompt1 = await page.getByTestId("hw-prompt").textContent();

  // neue Aufgabe: Fläche leer, Seitenzähler weiter
  await page.getByRole("button", { name: "Neue Aufgabe" }).click();
  await expect(page.getByText("Seite 2", { exact: true })).toBeVisible();
  await expect.poll(() => ink(page)).toBe(0);
  await write(page, pad.x + 200, pad.y + 200);

  await page.screenshot({ path: "test-results/schreibprobe.png" });
  // Stand bleibt nach Neuladen erhalten
  await page.waitForTimeout(1700);
  await page.reload();
  await expect(page.getByText("Seite 2", { exact: true })).toBeVisible();
  await expect.poll(() => ink(page)).toBeGreaterThan(5);

  // Export für Claude: Aufgaben + Striche
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Für Claude" }).click()]);
  const data = JSON.parse(await (await dl.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8")));
  expect(data.format).toBe("nexus-handschrift");
  expect(data.seiten).toHaveLength(2);
  expect(data.seiten[0].text).toBe(prompt1);
  expect(data.seiten[0].striche[0].punkte.length).toBeGreaterThan(5);
  expect(data.seiten[0].striche[0].pen).toBe(false);

  for (const [label, ext] of [["PNG", ".png"], ["HTML", ".html"], ["PDF", ".pdf"]] as const) {
    const [f] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: label, exact: true }).click()]);
    expect(f.suggestedFilename().endsWith(ext)).toBe(true);
    if (ext === ".pdf") { const buf = Buffer.concat(await (await f.createReadStream()).toArray()); expect(buf.subarray(0, 5).toString()).toBe("%PDF-"); }
  }

  // Speichern legt eine Zeichnung an (wird mit Nexus abgeglichen) und öffnet sie auf Wunsch
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator(".ds-hw-status")).toContainText("Gespeichert: 2 Seiten");
  await page.getByRole("button", { name: "Als Zeichnung öffnen" }).click();
  await waitEditor(page);
  const els = (await elements(page)).filter((e) => !e.isDeleted);
  await page.getByRole("button", { name: "Alles einpassen (Umschalt+1)" }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/schreibprobe-zeichnung.png" });
  expect(els.filter((e) => e.type === "frame")).toHaveLength(2);
  expect(els.filter((e) => e.type === "freedraw")).toHaveLength(2);
  expect(els.some((e) => e.type === "text" && e.text?.includes(prompt1!))).toBe(true);
  expect(els.filter((e) => e.type === "freedraw").every((e) => !!e.frameId)).toBe(true);

  // zurück, weiterschreiben, erneut speichern → dieselbe Zeichnung wird aktualisiert
  await page.goto("./#/schreibprobe");
  await write(page, pad.x + 300, pad.y + 300);
  await page.getByRole("button", { name: "Speichern" }).click();
  await expect(page.locator(".ds-hw-status")).toContainText("Gespeichert: 2 Seiten");
  await page.goto("./");
  await expect(page.getByRole("listitem").filter({ hasText: "Schreibprobe" })).toHaveCount(1);
});
