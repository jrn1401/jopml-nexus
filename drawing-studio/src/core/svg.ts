// Einfacher SVG-Renderer ohne DOM (für den MCP-Server und Vorschauen in Node).
// Er zeichnet die Geometrie sauber (ohne Handzeichnungs-Effekt). Pixelgenaue Exporte
// erzeugt die App selbst mit Excalidraws exportToSvg.
import type { RawElement } from "./structured.ts";
import type { StoredFile } from "./doc.ts";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const color = (c: string | undefined, fallback: string) => (c && /^(#[0-9a-fA-F]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\))$/.test(c) ? c : fallback);
const num = (n: unknown, d = 0) => (typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : d);

export function renderSvg(elements: readonly RawElement[], opts: { background?: string; files?: Record<string, StoredFile>; padding?: number } = {}): string {
  const els = elements.filter((e) => !e.isDeleted && e.customData?.hidden !== true && e.type !== "selection");
  const pad = opts.padding ?? 24;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const e of els) {
    const pts = e.points?.length ? e.points.map(([px, py]) => [e.x + px, e.y + py]) : [[e.x, e.y], [e.x + e.width, e.y + e.height]];
    for (const [px, py] of pts) { x1 = Math.min(x1, px); y1 = Math.min(y1, py); x2 = Math.max(x2, px); y2 = Math.max(y2, py); }
  }
  if (!els.length) { x1 = 0; y1 = 0; x2 = 100; y2 = 100; }
  const W = num(x2 - x1 + pad * 2), H = num(y2 - y1 + pad * 2);
  const ox = pad - x1, oy = pad - y1;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  parts.push(`<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="context-stroke"/></marker></defs>`);
  parts.push(`<rect width="100%" height="100%" fill="${color(opts.background, "#ffffff")}"/>`);
  for (const e of els) {
    const stroke = color(e.strokeColor, "#1e1e1e");
    const fill = e.backgroundColor && e.backgroundColor !== "transparent" ? color(e.backgroundColor, "none") : "none";
    const sw = num(e.strokeWidth, 2);
    const dash = e.strokeStyle === "dashed" ? ' stroke-dasharray="8 6"' : e.strokeStyle === "dotted" ? ' stroke-dasharray="2 5"' : "";
    const op = typeof e.opacity === "number" && e.opacity < 100 ? ` opacity="${e.opacity / 100}"` : "";
    const x = num(e.x + ox), y = num(e.y + oy), w = num(e.width), h = num(e.height);
    const rot = e.angle ? ` transform="rotate(${num((e.angle * 180) / Math.PI)} ${num(x + w / 2)} ${num(y + h / 2)})"` : "";
    const common = `stroke="${stroke}" stroke-width="${sw}" fill="${fill}"${dash}${op}${rot}`;
    switch (e.type) {
      case "rectangle": case "frame": case "magicframe": case "embeddable": case "iframe": {
        const r = e.roundness ? Math.min(16, w / 4, h / 4) : 0;
        parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${num(r)}" ${e.type === "frame" ? `stroke="#868e96" stroke-width="1" fill="none"${rot}` : common}/>`);
        if (e.type === "frame" && e.name) parts.push(`<text x="${x}" y="${num(y - 6)}" font-family="sans-serif" font-size="13" fill="#868e96">${esc(String(e.name))}</text>`);
        break;
      }
      case "ellipse":
        parts.push(`<ellipse cx="${num(x + w / 2)}" cy="${num(y + h / 2)}" rx="${num(w / 2)}" ry="${num(h / 2)}" ${common}/>`);
        break;
      case "diamond":
        parts.push(`<polygon points="${num(x + w / 2)},${y} ${num(x + w)},${num(y + h / 2)} ${num(x + w / 2)},${num(y + h)} ${x},${num(y + h / 2)}" ${common}/>`);
        break;
      case "line": case "arrow": case "freedraw": {
        const pts = (e.points ?? []).map(([px, py]) => `${num(x + px)},${num(y + py)}`).join(" ");
        const closed = e.type === "line" && fill !== "none";
        const tag = closed ? "polygon" : "polyline";
        const markers = e.type === "arrow" ? `${e.endArrowhead ? ' marker-end="url(#ah)"' : ""}${e.startArrowhead ? ' marker-start="url(#ah)"' : ""}` : "";
        parts.push(`<${tag} points="${pts}" ${e.type === "freedraw" ? `stroke="${stroke}" stroke-width="${num(sw * 1.5)}" fill="none" stroke-linecap="round" stroke-linejoin="round"${op}` : common.replace(`fill="${fill}"`, `fill="${closed ? fill : "none"}"`)}${markers}/>`);
        break;
      }
      case "text": {
        const fs = num(e.fontSize, 20);
        const lines = String(e.text ?? "").split("\n");
        const anchor = e.textAlign === "center" ? "middle" : e.textAlign === "right" ? "end" : "start";
        const tx = anchor === "middle" ? num(x + w / 2) : anchor === "end" ? num(x + w) : x;
        const family = e.fontFamily === 3 ? "ui-monospace, monospace" : "Nunito, Helvetica, Arial, sans-serif";
        parts.push(`<text x="${tx}" y="${num(y + fs)}" font-family="${family}" font-size="${fs}" fill="${stroke}" text-anchor="${anchor}"${op}${rot}>${lines.map((l, i) => `<tspan x="${tx}" dy="${i ? num(fs * 1.25) : 0}">${esc(l)}</tspan>`).join("")}</text>`);
        break;
      }
      case "image": {
        const f = e.fileId ? opts.files?.[e.fileId] : undefined;
        if (f && /^data:image\/(png|jpeg|webp|gif);base64,/.test(f.dataURL)) parts.push(`<image x="${x}" y="${y}" width="${w}" height="${h}" href="${f.dataURL}"${rot}/>`);
        else parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#e9ecef" stroke="#adb5bd"${rot}/>`);
        break;
      }
    }
  }
  parts.push("</svg>");
  return parts.join("\n");
}
