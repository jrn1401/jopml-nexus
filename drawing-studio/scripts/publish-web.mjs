// Kopiert den Web-Build (dist/) nach ../draw/ – dort liefert GitHub Pages Drawing Studio aus
// (https://jrn1401.github.io/jopml-nexus/draw/). Nexus selbst hat keinen Build-Schritt,
// deshalb liegt der fertige Build im Repository.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "dist");
const dest = join(root, "..", "draw");
const fail = (m) => { console.error(m); process.exit(1); };

if (!existsSync(join(src, "index.html"))) fail("Kein Build gefunden: erst `npm run build` ausführen.");
const sw = readFileSync(join(src, "sw.js"), "utf8");
if (/PRECACHE = __PRECACHE__|ds-__VERSION__/.test(sw)) fail("sw.js wurde nicht befüllt – Build prüfen.");
// Keine Bibliotheken oder Schriften von US-CDNs (Einwilligung)
for (const f of readdirSync(join(src, "assets")).filter((f) => f.endsWith(".js") || f.endsWith(".css"))) {
  if (/esm\.sh|unpkg\.com|cdn\.jsdelivr|cdnjs\.cloudflare/.test(readFileSync(join(src, "assets", f), "utf8"))) fail(`CDN-Adresse in ${f} gefunden – nicht veröffentlichen.`);
}
rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
writeFileSync(join(dest, "README.md"), "# draw/\n\nAutomatisch erzeugt aus `drawing-studio/` mit `npm run build:web`. Nicht von Hand ändern.\n");
console.log(`Veröffentlicht nach ${dest}`);
