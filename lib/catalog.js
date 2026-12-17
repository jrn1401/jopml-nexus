// Katalog für Apps, Skills und Plugins (catalog/*.json) – reine Logik ohne Browser, damit node --test sie prüfen kann.
// validateManifest prüft das einheitliche Manifest, pickSkills wählt passende Skills zu einem Auftrag.

/** Alle Rechte, die eine App oder ein Plugin erbitten darf. sensitive = vor dem Aktivieren besonders hervorheben. */
export const PERMISSIONS = {
  "app.heartbeat": ["Lebenszeichen senden", false],
  "app.logs": ["Protokolle schreiben", false],
  "app.metrics": ["Messwerte senden", false],
  "drawings.own": ["Eigene Zeichnungen lesen und speichern", false],
  "display.read": ["Status für ein Display lesen", false],
  "events.read": ["Deine Events lesen", false],
  "projects.read": ["Deine Projekte lesen", true],
  "tasks.read": ["Deine Aufgaben lesen", false],
  "tasks.write": ["Aufgaben anlegen", false],
  notify: ["Dir Benachrichtigungen schicken", false],
  "kinetz.worker": ["Als KI-Netz-Rechner arbeiten", true],
  "kinetz.worker.own": ["Deine eigenen KI-Netz-Rechner sehen", false],
  "kinetz.jobs.own": ["Eigene KI-Aufgaben stellen", false],
};

const KINDS = { app: ["desktop", "web", "agent", "device"], status: ["geplant", "beta", "stabil", "veraltet"], audience: ["all", "admin"] };
const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const VER_RE = /^\d+\.\d+\.\d+$/;
// Erlaubte Ziele: Nexus-Adressen (#/…) oder relative Seiten im selben Ordner – nie fremde Domains.
const OPEN_RE = /^(#\/[\w\-/]*|[a-z0-9-]+(\.html|\/))$/;

/** Prüft einen Eintrag. type = "app" | "plugin" | "skill". Gibt eine Liste deutscher Fehlermeldungen zurück (leer = gültig). */
export function validateManifest(type, m) {
  const e = [];
  if (!m || typeof m !== "object") return ["Kein Objekt"];
  const req = (k) => { if (m[k] === undefined || m[k] === "") e.push(`${k} fehlt`); };
  req("id"); req("version"); req("description");
  if (m.id && !ID_RE.test(m.id)) e.push(`id „${m.id}“ ungültig (nur a–z, 0–9, -)`);
  if (m.version && !VER_RE.test(m.version)) e.push(`version „${m.version}“ ist keine x.y.z-Version`);
  if (m.description && m.description.length > 300) e.push("description länger als 300 Zeichen");
  if (type === "app" || type === "plugin") {
    req("name");
    if (m.status && !KINDS.status.includes(m.status)) e.push(`status „${m.status}“ unbekannt`);
    if (m.audience && !KINDS.audience.includes(m.audience)) e.push(`audience „${m.audience}“ unbekannt`);
    if (m.open && !OPEN_RE.test(m.open)) e.push(`open „${m.open}“ ist keine Nexus-Adresse`);
    if (!Array.isArray(m.permissions)) e.push("permissions fehlt (Liste, darf leer sein)");
    else for (const p of m.permissions) if (!PERMISSIONS[p]) e.push(`Recht „${p}“ unbekannt`);
  }
  if (type === "app") {
    if (!KINDS.app.includes(m.kind)) e.push(`kind „${m.kind}“ unbekannt`);
    if (m.commands && !m.commands.every((c) => /^[a-z][a-z0-9_]{0,30}$/.test(c))) e.push("commands: nur feste Befehlsnamen erlaubt");
  }
  if (type === "skill") {
    req("title");
    for (const k of ["triggers", "aliases", "implies"]) if (!Array.isArray(m[k])) e.push(`${k} fehlt (Liste)`);
    if (m.generated !== false) for (const k of ["purpose", "steps", "rules", "security", "checks", "output", "limits"]) if (!m[k] || (Array.isArray(m[k]) && !m[k].length)) e.push(`${k} fehlt`);
  }
  return e;
}

/** Prüft einen ganzen Katalog: Einträge, doppelte IDs, unbekannte Verweise. */
export function validateCatalog(skills = [], apps = [], plugins = []) {
  const errs = [];
  const ids = new Set();
  const names = new Map();
  for (const s of skills) {
    for (const x of validateManifest("skill", s)) errs.push(`Skill ${s.id}: ${x}`);
    if (ids.has(s.id)) errs.push(`Skill ${s.id} doppelt`);
    ids.add(s.id);
  }
  for (const s of skills) for (const a of [s.id, ...(s.aliases || [])]) {
    if (names.has(a) && names.get(a) !== s.id) errs.push(`Name „${a}“ gehört zu ${names.get(a)} und ${s.id}`);
    names.set(a, s.id);
  }
  for (const s of skills) for (const i of s.implies || []) if (!ids.has(i)) errs.push(`Skill ${s.id}: implies „${i}“ unbekannt`);
  const seen = new Set();
  for (const a of apps) { for (const x of validateManifest("app", a)) errs.push(`App ${a.id}: ${x}`); if (seen.has(a.id)) errs.push(`App ${a.id} doppelt`); seen.add(a.id); }
  for (const p of plugins) {
    for (const x of validateManifest("plugin", p)) errs.push(`Plugin ${p.id}: ${x}`);
    for (const s of p.skills || []) if (!ids.has(s)) errs.push(`Plugin ${p.id}: Skill „${s}“ unbekannt`);
  }
  return errs;
}

const norm = (t) => String(t || "").toLowerCase().normalize("NFC");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Wortanfang („events“ trifft „event“); kurze Wörter (≤ 3 Zeichen wie „ki“, „pr“) nur als ganzes Wort, sonst träfe „ki“ auch „Kinder“.
const hit = (text, word) => { const w = norm(word); return new RegExp(`(^|[^a-zäöüß0-9])${escapeRe(w)}${w.length <= 3 ? "($|[^a-zäöüß0-9])" : ""}`, "u").test(text); };

/** Name oder Alias → Skill-ID (z. B. "launch-ready-dev" → "jopml-entwicklung"). */
export function resolveSkill(name, skills) {
  const n = norm(name).trim();
  return skills.find((s) => s.id === n || (s.aliases || []).includes(n))?.id || null;
}

/**
 * Wählt Skills für einen Auftrag. Treffer in triggers zählen 2, im Titel 1. Danach kommen implies dazu
 * (rekursiv, ohne Schleifen). jopml-master ist immer dabei, wenn es ihn gibt.
 * Rückgabe: [{ id, score, why }] – direkt getroffene zuerst, dann mitgezogene.
 */
export function pickSkills(text, skills, { max = 8 } = {}) {
  const t = norm(text);
  const byId = new Map(skills.map((s) => [s.id, s]));
  const scored = [];
  for (const s of skills) {
    if (s.id === "jopml-master") continue;
    let score = 0;
    const words = [];
    for (const w of s.triggers || []) if (hit(t, w)) { score += 2; words.push(w); }
    for (const a of [s.id, ...(s.aliases || [])]) if (t.includes(a)) { score += 3; words.push(a); }
    if (score) scored.push({ id: s.id, score, why: `Treffer: ${[...new Set(words)].join(", ")}` });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const out = [];
  const have = new Set();
  const add = (x) => { if (!have.has(x.id) && out.length < max) { have.add(x.id); out.push(x); } };
  if (byId.has("jopml-master")) add({ id: "jopml-master", score: 0, why: "Einstieg (immer)" });
  for (const x of scored) add(x);
  const queue = [...out];
  while (queue.length) {
    const cur = queue.shift();
    for (const i of byId.get(cur.id)?.implies || []) if (byId.has(i) && !have.has(i)) { const x = { id: i, score: 0, why: `gehört zu ${cur.id}` }; add(x); queue.push(x); }
  }
  return out;
}

/** Rechte eines Eintrags als lesbare Liste (für die Freigabe-Abfrage). */
export function describePermissions(perms = []) {
  return perms.map((p) => ({ id: p, label: PERMISSIONS[p]?.[0] || p, sensitive: !!PERMISSIONS[p]?.[1] }));
}
