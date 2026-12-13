// Erzeugt PNG-Symbole aus public/icon.svg (Web-App, iPad, Desktop). Aufruf: node scripts/icons.mjs
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
const svg = readFileSync(new URL("../public/icon.svg", import.meta.url), "utf8");
const out = [["public/icon-192.png", 192, 0], ["public/icon-512.png", 512, 0], ["public/apple-touch-icon.png", 180, 0], ["public/icon-maskable-512.png", 512, 0.1], ["desktop/app-icon.png", 1024, 0]];
const b = await chromium.launch();
const p = await b.newPage();
for (const [file, size, pad] of out) {
  await p.setViewportSize({ width: size, height: size });
  const inner = Math.round(size * (1 - pad * 2));
  await p.setContent(`<html><body style="margin:0;background:${pad ? "#0c0c0e" : "transparent"};display:grid;place-items:center;width:${size}px;height:${size}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</body></html>`);
  mkdirSync(new URL(`../${file.split("/").slice(0, -1).join("/")}`, import.meta.url), { recursive: true });
  writeFileSync(new URL(`../${file}`, import.meta.url), await p.screenshot({ omitBackground: !pad, clip: { x: 0, y: 0, width: size, height: size } }));
}
await b.close();
console.log("Symbole erzeugt");
