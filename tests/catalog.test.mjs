// Katalog (catalog/*.json) + Skill-Auswahl + Automatisierungs-Regeln. Lauf: node --test tests/catalog.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { validateManifest, validateCatalog, pickSkills, resolveSkill, describePermissions } from "../lib/catalog.js";
import { problem, fromForm, describeTrigger, TEMPLATES } from "../lib/automations.js";

const read = (f) => JSON.parse(readFileSync(new URL(`../catalog/${f}.json`, import.meta.url), "utf8"));
const skills = read("skills").skills, apps = read("apps").apps, plugins = read("plugins").plugins;
const ids = (list) => list.map((x) => x.id);

test("Katalog ist gültig (Manifeste, keine doppelten IDs/Namen, Verweise existieren)", () => {
  assert.deepEqual(validateCatalog(skills, apps, plugins), []);
});

test("jeder Skill hat SKILL.md und ZIP, Plugins verweisen auf echte Seiten", () => {
  for (const s of skills) {
    assert.ok(existsSync(new URL(`../skills/${s.id}/SKILL.md`, import.meta.url)), `${s.id}/SKILL.md fehlt`);
    assert.ok(existsSync(new URL(`../skills/${s.id}.zip`, import.meta.url)), `${s.id}.zip fehlt`);
  }
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  for (const p of plugins) assert.ok(app.includes(`\\/${p.open.slice(2).split("/")[0]}`), `Route für ${p.open} fehlt in app.js`);
});

test("erzeugte SKILL.md haben alle 13 Abschnitte", () => {
  for (const s of skills.filter((x) => x.generated !== false)) {
    const md = readFileSync(new URL(`../skills/${s.id}/SKILL.md`, import.meta.url), "utf8");
    assert.match(md, new RegExp(`^---\\nname: ${s.id}\\n`));
    for (let i = 1; i <= 13; i++) assert.ok(md.includes(`\n## ${i}. `), `${s.id}: Abschnitt ${i} fehlt`);
  }
});

test("Manifest-Prüfung findet Fehler", () => {
  assert.ok(validateManifest("app", { id: "x", version: "1", description: "d", name: "n", kind: "rakete", permissions: ["alles"] }).length >= 3);
  assert.ok(validateManifest("plugin", { id: "Böse ID", version: "1.0.0", description: "d", name: "n", permissions: [], open: "https://evil.example" }).some((e) => e.includes("open")));
  assert.ok(validateManifest("app", { id: "a1", version: "1.0.0", description: "d", name: "n", kind: "agent", permissions: [], commands: ["rm -rf /"] }).some((e) => e.includes("commands")));
  assert.deepEqual(validateManifest("plugin", { id: "ok-1", version: "1.0.0", description: "d", name: "n", permissions: ["notify"], open: "#/gaming" }), []);
});

test("doppelter Alias wird erkannt", () => {
  const a = { ...skills[1], aliases: ["gleich"] }, b = { ...skills[2], aliases: ["gleich"] };
  assert.ok(validateCatalog([a, b], [], []).some((e) => e.includes("gleich")));
});

test("Website für ein Event → Entwicklung, Design, Event, Sicherheit, Deploy, Recht", () => {
  const got = ids(pickSkills("Baue mir eine Website für mein Event mit Tickets", skills));
  for (const want of ["jopml-master", "jopml-entwicklung", "design-system", "event-management", "sicherheit", "github-deploy", "website-compliance"]) assert.ok(got.includes(want), `${want} fehlt in ${got}`);
  assert.equal(got[0], "jopml-master");
});

test("Skill-Auswahl: kurze Wörter nur als ganzes Wort, Aliase greifen", () => {
  assert.ok(!ids(pickSkills("Kinder-Geburtstag basteln", skills)).includes("ki-router"));
  assert.ok(ids(pickSkills("welche KI ist am günstigsten?", skills)).includes("ki-router"));
  assert.ok(ids(pickSkills("roblox laggt, GPU belegt", skills)).includes("gaming"));
  assert.ok(ids(pickSkills("roblox laggt", skills)).includes("ki-router"), "gaming zieht ki-router mit");
  assert.equal(resolveSkill("launch-ready-dev", skills), "jopml-entwicklung");
  assert.equal(resolveSkill("homelab-knoten", skills), "homelab-infra");
  assert.equal(resolveSkill("gibtsnicht", skills), null);
  assert.ok(pickSkills("supabase migration rls tabelle", skills, { max: 3 }).length <= 3);
});

test("Rechte werden lesbar, sensible markiert", () => {
  const d = describePermissions(["projects.read", "notify"]);
  assert.equal(d[0].sensitive, true);
  assert.equal(d[1].sensitive, false);
});

test("Automatisierungen: gleiche Regeln wie in der Datenbank", () => {
  assert.equal(problem({ type: "shell" }, []), "Unbekannter Auslöser");
  assert.match(problem({ type: "interval", minutes: 5 }, [{ type: "notify", title: "x" }]), /15 Minuten/);
  assert.match(problem({ type: "daily", at: "25:00" }, [{ type: "notify", title: "x" }]), /Uhrzeit/);
  assert.match(problem({ type: "daily" }, [{ type: "webhook", title: "x" }]), /Nur Benachrichtigung/);
  assert.match(problem({ type: "weekly", at: "08:00" }, [{ type: "notify", title: "x" }]), /Wochentag/);
  for (const t of TEMPLATES) assert.equal(problem(t.trigger, t.actions), null, t.name);
  const o = fromForm({ name: "A", type: "weekly", at: "07:15", weekday: "3", action: "task", title: "Müll", body: "", due: "1" });
  assert.deepEqual(o, { name: "A", trigger: { type: "weekly", at: "07:15", weekday: 3 }, actions: [{ type: "task", title: "Müll", due_in_days: 1 }] });
  assert.equal(problem(o.trigger, o.actions), null);
  assert.equal(describeTrigger(o.trigger), "jeden Mi um 07:15 Uhr");
});

test("SQL-Regeln und Browser-Regeln stimmen überein (gleiche Fehlertexte)", () => {
  const sql = readFileSync(new URL("../supabase/migrations/nx_extensions.sql", import.meta.url), "utf8");
  for (const msg of ["Unbekannter Auslöser", "Kürzester Takt sind 15 Minuten", "Uhrzeit ungültig (HH:MM)", "Wochentag 1–7 fehlt", "1 bis 5 Aktionen nötig", "Nur Benachrichtigung oder Aufgabe erlaubt"]) assert.ok(sql.includes(msg), msg);
});
