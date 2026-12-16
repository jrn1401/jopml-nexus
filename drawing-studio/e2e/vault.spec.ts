import { test, expect, type Page } from "@playwright/test";
import { prepare, waitEditor, elements } from "./helpers.ts";

async function openVault(page: Page) {
  await prepare(page);
  await page.goto("./");
  await page.getByRole("button", { name: /Ideen-Vault/ }).click();
}

async function addIdea(page: Page, text: string) {
  const field = page.getByLabel("Idee eingeben");
  await field.fill(text);
  await field.press("Enter");
}

test.describe("Ideen-Vault", () => {
  test("anlegen, Ideen eintippen, einsortieren, Notiz, bleibt nach Neuladen, als Mindmap öffnen", async ({ page }) => {
    await openVault(page);
    await page.getByLabel("Name der Mitte").fill("Meine Ideen");
    await page.getByRole("button", { name: "Vault anlegen" }).click();
    await expect(page.getByLabel("Idee eingeben")).toBeVisible();

    await addIdea(page, "Nexus");
    await addIdea(page, "Nexus für alle öffnen");
    await addIdea(page, "Mathe lernen bis 20.12.");
    await expect(page.getByRole("list", { name: "Zuletzt eingeordnet" })).toContainText("Nexus für alle öffnen → Nexus");
    await expect(page.locator(".ds-vault-count")).toHaveText(/[45] Ideen/);

    await page.getByRole("radio", { name: "Liste" }).or(page.getByRole("button", { name: "Liste" })).first().click();
    await page.locator(".ds-vt-item", { hasText: "Nexus für alle öffnen" }).click();
    const detail = page.getByRole("region", { name: "Idee bearbeiten" });
    await detail.getByLabel("Notiz").fill("Mit AGB und Login für Freunde #wichtig");
    await detail.getByLabel("Titel").click(); // Notiz verlassen → speichert
    await detail.getByLabel("Status").selectOption("in Arbeit");
    await expect(page.locator(".ds-vt-item", { hasText: "Nexus für alle öffnen" })).toContainText("in Arbeit");

    await page.waitForTimeout(500);
    await page.reload();
    await page.getByRole("radio", { name: "Liste" }).or(page.getByRole("button", { name: "Liste" })).first().click();
    await expect(page.locator(".ds-vt-item", { hasText: "Nexus für alle öffnen" })).toContainText("Notiz");

    await page.getByRole("button", { name: /Als Mindmap/ }).click();
    await waitEditor(page);
    const els = (await elements(page)).filter((e) => !e.isDeleted && typeof e.customData?.mindNode === "string");
    const n = els.find((e) => e.customData!.mindLabel === "Nexus für alle öffnen")!;
    expect(n.customData).toMatchObject({ mindNote: "Mit AGB und Login für Freunde #wichtig", mindStatus: "in Arbeit", mindTags: ["wichtig"] });
  });

  test("übernimmt Ideen aus einem „Ideen-Eingang“ (von Claude/ChatGPT/Gemini) und exportiert für Obsidian", async ({ page }) => {
    await openVault(page);
    await page.getByRole("button", { name: "Vault anlegen" }).click();
    await addIdea(page, "Schule");
    await page.waitForTimeout(400);
    // Eingangs-Zeichnung so ablegen, wie sie der Abgleich mit Nexus herunterladen würde
    await page.evaluate(() => new Promise<void>((resolve, reject) => {
      const req = indexedDB.open("nexus-drawing-studio", 1);
      req.onsuccess = () => {
        const now = new Date().toISOString();
        const t = req.result.transaction("docs", "readwrite");
        t.objectStore("docs").put({
          id: "11111111-1111-4111-8111-111111111111", title: "Ideen-Eingang 2026-12-16 10:00", projectId: null, projectName: null, favorite: false, tags: [],
          createdAt: now, updatedAt: now, rev: 1, dirty: false, deletedAt: null, thumb: null, elementCount: 1, role: "owner", ownerId: null, localOnly: false, shareToken: null,
          content: { type: "nexus-drawing", version: 1, appState: {}, files: {}, meta: { layers: [{ id: "default", name: "Ebene 1", visible: true, locked: false }] },
            elements: [{ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Schule > Referat Physik\nTokens im KI-Netz teilen", version: 1, versionNonce: 1, isDeleted: false, groupIds: [], customData: { ideaSource: "chatgpt" } }] },
        });
        t.oncomplete = () => resolve();
        t.onerror = () => reject(t.error);
      };
      req.onerror = () => reject(req.error);
    }));
    await page.reload();
    await expect(page.locator(".ds-vault-count")).toHaveText(/3 Ideen/);
    await page.getByRole("radio", { name: "Liste" }).or(page.getByRole("button", { name: "Liste" })).first().click();
    await expect(page.locator(".ds-vt-item", { hasText: "Referat Physik" })).toBeVisible();

    // Eingang liegt danach im Papierkorb
    const trashed = await page.evaluate(() => new Promise<boolean>((resolve) => {
      const req = indexedDB.open("nexus-drawing-studio", 1);
      req.onsuccess = () => { const g = req.result.transaction("docs").objectStore("docs").get("11111111-1111-4111-8111-111111111111"); g.onsuccess = () => resolve(!!g.result?.deletedAt); };
    }));
    expect(trashed).toBe(true);

    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Obsidian-Export" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^ideen-vault-.*\.zip$/);
    const buf = await (await dl.createReadStream()).toArray();
    const bytes = Buffer.concat(buf);
    expect(bytes.subarray(0, 2).toString()).toBe("PK");
    expect(bytes.includes(Buffer.from("Ideen-Vault/Schule/Referat Physik.md"))).toBe(true);
    expect(bytes.includes(Buffer.from("graph.json"))).toBe(true);
  });
});
