// Vorschaubilder für Vorlagen und Komponenten: die echte Vorlage wird in Elemente umgewandelt und
// als kleines SVG gezeichnet (kein Bild-Asset, keine Netzanfrage). Ergebnis wird pro ID zwischengespeichert.
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { TEMPLATES } from "../core/templates.ts";
import { COMPONENTS } from "../core/components.ts";
import { toSkeleton, type RawElement } from "../core/structured.ts";
import { renderSvg } from "../core/svg.ts";

const cache = new Map<string, string>();

function preview(key: string, build: () => Parameters<typeof toSkeleton>[0]): string {
  const hit = cache.get(key);
  if (hit) return hit;
  let url = "";
  try {
    const els = convertToExcalidrawElements(toSkeleton(build()) as never, { regenerateIds: true }) as unknown as RawElement[];
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderSvg(els, { background: "#ffffff", padding: 16 }))}`;
  } catch (e) {
    console.warn("Vorschau fehlgeschlagen", key, e);
  }
  cache.set(key, url);
  return url;
}

export function templatePreview(id: string): string {
  const t = TEMPLATES.find((x) => x.id === id);
  return t ? preview(`t:${id}`, t.build) : "";
}

export function componentPreview(id: string): string {
  const c = COMPONENTS.find((x) => x.id === id);
  return c ? preview(`c:${id}`, c.build) : "";
}
