// node --experimental-strip-types --test supabase/functions/nx-apps/homelab.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { roleOf, toNode, homelabList, MAX_NODES, HOMELAB_PLATFORM_FILTER } from "./homelab.ts";

const NOW = Date.parse("2026-12-16T12:00:00Z");
const fresh = new Date(NOW - 20_000).toISOString();
const old = new Date(NOW - 10 * 60_000).toISOString();

test("Rolle aus platform", () => {
  assert.equal(roleOf("Linux-server"), "server");
  assert.equal(roleOf("Windows-ai-node"), "ai-node");
  assert.equal(roleOf("Linux-pi"), "pi");
  assert.equal(roleOf("Windows"), null);
  assert.equal(roleOf("creator-suite"), null);
  assert.equal(roleOf(null), null);
});

test("nur Homelab-Apps, keine Hostnamen", () => {
  const n = toNode({ name: "homelab-server", platform: "Linux-server", host: "geheim.local", status: "online",
    metrics: { ram_used_pct: 41.26, disk_free_pct: 63, load_1m: 0.4, containers: 7, secret: "x" }, last_seen: fresh }, NOW)!;
  assert.equal(n.status, "online"); assert.equal(n.ram_used_pct, 41.3); assert.equal(n.containers, 7);
  assert.equal(JSON.stringify(n).includes("geheim"), false);
  assert.equal(JSON.stringify(n).includes("secret"), false);
  assert.equal(toNode({ name: "Claude Code", platform: "node-win32", status: "online", last_seen: fresh }, NOW), null);
});

test("offline nach 3 Abfragen ohne Meldung", () => {
  const n = toNode({ name: "m4", platform: "Windows-ai-node", status: "online", last_seen: old, poll_seconds: 30 }, NOW)!;
  assert.equal(n.status, "offline"); assert.equal(n.warn, "offline");
});

test("Warnung bei voller Platte und hohem RAM", () => {
  const d = toNode({ name: "pi", platform: "Linux-pi", status: "online", metrics: { disk_free_pct: 4 }, last_seen: fresh }, NOW)!;
  assert.equal(d.status, "warnung"); assert.match(d.warn!, /Platte/);
  const r = toNode({ name: "pi", platform: "Linux-pi", status: "online", metrics: { ram_used_pct: 97 }, last_seen: fresh }, NOW)!;
  assert.equal(r.status, "warnung"); assert.match(r.warn!, /RAM/);
});

test("Werte werden begrenzt, Unsinn wird null", () => {
  const n = toNode({ name: "x", platform: "Linux-server", status: "online", metrics: { ram_used_pct: 400, disk_free_pct: "voll", containers: -3 }, last_seen: fresh }, NOW)!;
  assert.equal(n.ram_used_pct, 100); assert.equal(n.disk_free_pct, null); assert.equal(n.containers, 0);
});

test("Liste sortiert, gezählt und begrenzt", () => {
  const apps = [
    { name: "laptop", platform: "Windows-pc", status: "online", last_seen: fresh },
    { name: "m4", platform: "Windows-ai-node", status: "online", last_seen: old },
    { name: "srv", platform: "Linux-server", status: "online", last_seen: fresh },
    { name: "Creator Suite", platform: "engine", status: "online", last_seen: fresh },
  ];
  const l = homelabList(apps, NOW);
  assert.deepEqual(l.nodes.map((n) => n.name), ["srv", "m4", "laptop"]);
  assert.equal(l.total, 3); assert.equal(l.online, 2);
  const many = Array.from({ length: 30 }, (_, i) => ({ name: "n" + i, platform: "Linux-pi", status: "online", last_seen: fresh }));
  assert.equal(homelabList(many, NOW).nodes.length, MAX_NODES);
});

test("PostgREST-Filter deckt alle Rollen ab", () => {
  assert.equal(HOMELAB_PLATFORM_FILTER, "platform.ilike.*-server,platform.ilike.*-ai-node,platform.ilike.*-pc,platform.ilike.*-pi");
});
