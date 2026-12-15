// Smoke-Test: Lädt Nexus wie ein Browser und prüft, dass Startseite und Anmeldung funktionieren –
// auch dann, wenn der Supabase-Server nicht antwortet (Ausfall 14.12.2026).
// Läuft ohne Netz: Supabase und Google werden blockiert. Aufruf: node tests/smoke.mjs (Server auf Port 8765).
import { chromium } from "playwright";

const BASE = process.env.SMOKE_BASE || "http://localhost:8765/";
const fails = [];
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FEHL"} ${msg}`); if (!ok) fails.push(msg); };

const browser = await chromium.launch();
async function open(path, { loggedIn = false } = {}) {
  const ctx = await browser.newContext({ serviceWorkers: "block" }); // Service Worker + Netz-Sperre bringt Headless-Chromium zum Absturz
  const page = await ctx.newPage();
  const errors = [], missing = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.url().startsWith(BASE) && r.status() >= 400) missing.push(`${r.status()} ${r.url()}`); });
  await page.route(/supabase\.co|gstatic\.com|accounts\.google\.com/, (r) => r.abort());
  if (loggedIn) await page.addInitScript(() => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem("cc-auth", JSON.stringify({ access_token: "x.eyJleHAiOjk5OTk5OTk5OTl9.y", refresh_token: "r", expires_at: exp, expires_in: 3600, token_type: "bearer", user: { id: "u", email: "test@example.org" } }));
  });
  await page.goto(BASE + path, { waitUntil: "load" });
  return { page, ctx, errors, missing };
}

// 1) Startseite ohne Anmeldung: Anmeldekarte da, Ausfall-Hinweis sichtbar, keine JS-Fehler, keine fehlenden Dateien
{
  const { page, ctx, errors, missing } = await open("");
  await page.waitForSelector(".login-card", { timeout: 15000 }).catch(() => {});
  check(await page.locator(".login-card h1").count() === 1, "Startseite: Anmeldekarte wird angezeigt");
  check(await page.getByText("Als Gast ausprobieren").count() > 0, "Startseite: Anmeldeknöpfe vorhanden");
  await page.waitForSelector(".server-down", { timeout: 15000 }).catch(() => {});
  check(await page.locator(".server-down").count() === 1, "Startseite: Hinweis „Server antwortet nicht“ erscheint bei Ausfall");
  check(errors.length === 0, `Startseite: keine JavaScript-Fehler ${errors.join(" | ")}`);
  check(missing.length === 0, `Startseite: alle eigenen Dateien gefunden ${missing.join(" | ")}`);
  await ctx.close();
}

// 2) Angemeldet, aber Server weg: klare Meldung statt Anmeldeseite
{
  const { page, ctx, errors } = await open("", { loggedIn: true });
  await page.waitForSelector("text=Server gerade nicht erreichbar", { timeout: 20000 }).catch(() => {});
  check(await page.getByText("Server gerade nicht erreichbar").count() === 1, "Angemeldet + Ausfall: Meldung „Server gerade nicht erreichbar“");
  check(await page.getByText("Jetzt erneut versuchen").count() === 1, "Angemeldet + Ausfall: Knopf „Jetzt erneut versuchen“");
  check(errors.length === 0, `Angemeldet + Ausfall: keine JavaScript-Fehler ${errors.join(" | ")}`);
  await ctx.close();
}

// 3) Handy-App: angemeldet, aber Server weg
{
  const { page, ctx, errors } = await open("m.html", { loggedIn: true });
  await page.waitForSelector("text=Server gerade nicht erreichbar", { timeout: 20000 }).catch(() => {});
  check(await page.getByText("Server gerade nicht erreichbar").count() === 1, "Handy-App + Ausfall: Meldung „Server gerade nicht erreichbar“");
  check(errors.length === 0, `Handy-App + Ausfall: keine JavaScript-Fehler ${errors.join(" | ")}`);
  await ctx.close();
}

// 4) Weitere Einstiegsseiten laden fehlerfrei
for (const path of ["m.html", "ki.html", "start.html"]) {
  const { page, ctx, errors, missing } = await open(path);
  await page.waitForTimeout(2500);
  check(errors.length === 0, `${path}: keine JavaScript-Fehler ${errors.join(" | ")}`);
  check(missing.length === 0, `${path}: alle eigenen Dateien gefunden ${missing.join(" | ")}`);
  await ctx.close();
}

// 5) + 6) Module statt langer Menüs – mit gespieltem Server (Admin und normaler Nutzer)
async function openFake(path, who) {
  const ctx = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/gstatic\.com|accounts\.google\.com/, (r) => r.abort());
  await page.route(/supabase\.co/, (r) => {
    const u = r.request().url();
    const body = /rpc\/cc_whoami/.test(u) ? who : /rpc\/cc_public_config/.test(u) ? { features: {} } : /\/rpc\/(cc_guest_list|cc_tasks_all|\w+_list)\b/.test(u) ? [] : /\/rpc\//.test(u) ? null : [];
    return r.fulfill({ status: 200, contentType: "application/json", headers: { "content-range": "0-0/0", "access-control-allow-origin": "*", "access-control-expose-headers": "content-range" }, body: JSON.stringify(body) });
  });
  await page.addInitScript(() => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    localStorage.setItem("cc-auth", JSON.stringify({ access_token: "x.eyJleHAiOjk5OTk5OTk5OTl9.y", refresh_token: "r", expires_at: exp, expires_in: 3600, token_type: "bearer", user: { id: "00000000-0000-0000-0000-000000000001", email: "test@example.org", user_metadata: {} } }));
  });
  await page.goto(BASE + path, { waitUntil: "load" });
  return { page, ctx, errors };
}
{
  const { page, ctx, errors } = await openFake("#/hosting", { admin: true, email: "test@example.org", id: "00000000-0000-0000-0000-000000000001" });
  await page.waitForSelector(".sidebar .nav a[data-hub]", { timeout: 20000 }).catch(() => {});
  const hubs = await page.locator(".sidebar .nav a[data-hub]").count();
  check(hubs >= 6 && hubs <= 8, `Admin: Seitenleiste hat wenige Module (${hubs})`);
  await page.waitForSelector(".hub-tabs a.on", { timeout: 15000 }).catch(() => {});
  check((await page.locator(".hub-tabs a.on").textContent().catch(() => ""))?.includes("Hosting"), "Admin: #/hosting liegt im Modul „Geräte & Server“ mit Reitern");
  check(await page.locator('.sidebar a[data-hub="geraete"].active').count() === 1, "Admin: Modul „Geräte & Server“ ist markiert");
  check(await page.locator('.hub-tabs a[href="#/betrieb"]').count() === 1, "Admin: Heim-PC ist Reiter in „Geräte & Server“");
  check(errors.length === 0, `Admin-Module: keine JavaScript-Fehler ${errors.join(" | ")}`);
  await ctx.close();
}
{
  const { page, ctx, errors } = await openFake("#/events", { admin: false, email: "test@example.org", id: "00000000-0000-0000-0000-000000000001" });
  await page.waitForSelector(".ws-nav a[data-hub]", { timeout: 20000 }).catch(() => {});
  const hubs = await page.locator(".ws-nav a[data-hub]").count();
  check(hubs >= 4 && hubs <= 7, `Nutzer: Kopfleiste hat wenige Module (${hubs})`);
  for (const r of ["#/verbindungen", "#/apps", "#/kinetz", "#/studio"]) {
    await page.evaluate((h) => { location.hash = h; }, r);
    await page.waitForSelector(`.hub-tabs a[href="${r}"].on`, { timeout: 15000 }).catch(() => {});
    check(await page.locator(`.hub-tabs a[href="${r}"].on`).count() === 1, `Nutzer: ${r} ist erreichbar und als Reiter markiert`);
  }
  check(errors.length === 0, `Nutzer-Module: keine JavaScript-Fehler ${errors.join(" | ")}`);
  await ctx.close();
}

await browser.close();
if (fails.length) { console.log(`\n${fails.length} Prüfung(en) fehlgeschlagen.`); process.exit(1); }
console.log("\nSMOKE-TEST BESTANDEN");
