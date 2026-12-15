import { test, expect } from "@playwright/test";
import { prepare } from "./helpers.ts";

// Chrome kann große IndexedDB-Einträge nach einem Absturz als null liefern.
// Früher: „Cannot read properties of null (reading 'projectName')“ und Fehlerseite.
test("Übersicht und Editor laufen weiter, wenn der Gerätespeicher kaputte Einträge liefert", async ({ page }) => {
  await prepare(page);
  await page.addInitScript(() => {
    const orig = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (this: IDBObjectStore, ...a: Parameters<typeof orig>) {
      const r = orig.apply(this, a);
      if (this.name === "docs") r.addEventListener("success", () => { Object.defineProperty(r, "result", { value: [null, ...(r.result as unknown[])] }); }, { once: true });
      return r;
    };
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await page.getByRole("button", { name: /Neue Zeichnung/ }).click();
  await expect(page.locator(".ds-editor")).toBeVisible();
  await page.goto("./");
  await expect(page.getByText("Unbenannte Zeichnung").first()).toBeVisible();
  await expect(page.getByText("Da ist etwas schiefgelaufen")).toHaveCount(0);
  expect(errors).toEqual([]);
});
