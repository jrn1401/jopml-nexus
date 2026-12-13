/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createHash } from "node:crypto";

const FONT_SRC = "node_modules/@excalidraw/excalidraw/dist/prod/fonts";
// Xiaolai (chinesische Handschrift, 13 MB) wird nicht mitgeliefert. Die CSP verhindert,
// dass Excalidraw stattdessen ein CDN lädt.
const SKIP_FONTS = new Set(["Xiaolai"]);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Kopiert die Excalidraw-Schriften lokal und schreibt die Precache-Liste in den Service Worker. */
function studioAssets(): Plugin {
  let outDir = "dist";
  return {
    name: "studio-assets",
    configResolved(c) { outDir = c.build.outDir; },
    closeBundle() {
      if (!existsSync(outDir)) return;
      for (const f of readdirSync(FONT_SRC)) {
        if (!SKIP_FONTS.has(f)) cpSync(join(FONT_SRC, f), join(outDir, "fonts", f), { recursive: true });
      }
      // Vorab geladen wird nur, was die App zum Start braucht (Einstieg + statische Importe,
      // deutsche Sprache, Schriften, Symbole). Mermaid, andere Sprachen usw. landen beim
      // ersten Gebrauch im Cache.
      const manifestPath = join(outDir, ".vite", "manifest.json");
      const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, { file: string; imports?: string[]; css?: string[]; assets?: string[] }>;
      const core = new Set<string>();
      const visit = (key: string) => {
        const m = manifest[key];
        if (!m || core.has(m.file)) return;
        core.add(m.file);
        m.css?.forEach((c) => core.add(c));
        m.assets?.forEach((a) => core.add(a));
        m.imports?.forEach(visit);
      };
      visit("index.html");
      Object.entries(manifest).filter(([k]) => /de-DE/.test(k)).forEach(([k]) => visit(k));
      rmSync(join(outDir, ".vite"), { recursive: true, force: true });
      const files = walk(outDir).map((p) => relative(outDir, p).split("\\").join("/"))
        .filter((p) => p !== "sw.js" && !p.endsWith(".map") && (!p.startsWith("assets/") || core.has(p)));
      const hash = createHash("sha256").update(files.join("|")).update(readFileSync(join(outDir, "index.html"))).digest("hex").slice(0, 12);
      const sw = join(outDir, "sw.js");
      const swOut = readFileSync(sw, "utf8").replace("const PRECACHE = __PRECACHE__;", `const PRECACHE = ${JSON.stringify(["./", ...files])};`).replace("ds-__VERSION__", `ds-${hash}`);
      if (/PRECACHE = __PRECACHE__|ds-__VERSION__/.test(swOut)) throw new Error("sw.js: Platzhalter nicht ersetzt");
      writeFileSync(sw, swOut);
    },
  };
}

/** Excalidraw nennt als Ersatzadresse für Schriften ein US-CDN (esm.sh). Ohne Einwilligung
 *  laden wir nichts von dort: Die Ersatzadresse zeigt auf die eigenen, lokal ausgelieferten Schriften. */
function noCdn(): Plugin {
  const CDN = /`https:\/\/esm\.sh\/\$\{[^\n]*?\/dist\/prod\/`/;
  let replaced = false;
  return {
    name: "no-cdn",
    enforce: "pre",
    transform(code, id) {
      if (!id.includes("@excalidraw/excalidraw") || !code.includes("ASSETS_FALLBACK_URL")) return null;
      if (!CDN.test(code)) return null;
      replaced = true;
      return { code: code.replace(CDN, '(typeof window!=="undefined"&&typeof window.EXCALIDRAW_ASSET_PATH==="string"?window.EXCALIDRAW_ASSET_PATH:"./")'), map: null };
    },
    buildEnd(err) {
      if (!err && this.environment?.mode === "build" && !replaced) this.error("no-cdn: Excalidraw-CDN-Adresse nicht gefunden – Excalidraw-Version prüfen.");
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: [noCdn(), react(), studioAssets()],
  define: { __DESKTOP__: JSON.stringify(mode === "desktop"), __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 10)) },
  build: {
    outDir: mode === "desktop" ? "dist-desktop" : "dist",
    target: "es2022",
    chunkSizeWarningLimit: 4000,
    sourcemap: false,
    manifest: true,
  },
  server: { port: 5173 },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    setupFiles: [],
  },
}));
