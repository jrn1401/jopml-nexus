// Minimaler PDF-Schreiber (PDF 1.4) für Bildseiten. Jede Seite enthält ein JPEG-Bild
// (DCTDecode, keine Neukodierung nötig). Keine Abhängigkeiten, läuft im Browser und in Node.

export interface PdfPage {
  /** JPEG-Bytes */
  jpeg: Uint8Array;
  /** Pixelmaße des Bildes */
  width: number;
  height: number;
}

export function buildPdf(pages: PdfPage[], opts: { title?: string; maxPt?: number } = {}): Uint8Array {
  if (!pages.length) throw new Error("PDF braucht mindestens eine Seite.");
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (d: Uint8Array | string) => { const b = typeof d === "string" ? enc.encode(d) : d; chunks.push(b); length += b.length; };
  const obj = (n: number, body: () => void) => { offsets[n] = length; push(`${n} 0 obj\n`); body(); push("\nendobj\n"); };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  // Objekt-Nummern: 1 Katalog, 2 Seitenbaum, 3 Info, dann je Seite: Seite, Inhalt, Bild
  const first = 4;
  const kids = pages.map((_, i) => `${first + i * 3} 0 R`).join(" ");
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`));
  const title = (opts.title ?? "Zeichnung").replace(/[()\\]/g, "\\$&").replace(/[^\x20-\x7E]/g, (c) => ({ ä: "ae", ö: "oe", ü: "ue", Ä: "Ae", Ö: "Oe", Ü: "Ue", ß: "ss" } as Record<string, string>)[c] ?? "?");
  obj(3, () => push(`<< /Title (${title}) /Producer (Nexus Drawing Studio) >>`));
  const maxPt = opts.maxPt ?? 1190; // A3-Langseite in Punkt als Obergrenze
  pages.forEach((p, i) => {
    const n = first + i * 3;
    const scale = Math.min(1, maxPt / Math.max(p.width, p.height)) * 0.75; // 96 dpi → 72 pt
    const w = Math.max(1, Math.round(p.width * scale)), h = Math.max(1, Math.round(p.height * scale));
    const content = `q\n${w} 0 0 ${h} 0 0 cm\n/Im${i} Do\nQ`;
    obj(n, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im${i} ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`));
    obj(n + 1, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    obj(n + 2, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push("\nendstream");
    });
  });
  const total = first + pages.length * 3;
  const xref = length;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let n = 1; n < total; n++) x += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(x);
  push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}
