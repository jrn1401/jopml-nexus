// Dokument-Verwaltung (lokal zuerst, dann Abgleich).
import { newDoc, uuid, type DrawingDoc, type DrawingContent } from "../core/doc.ts";
import { toSkeleton } from "../core/structured.ts";
import { TEMPLATES } from "../core/templates.ts";
import { localStore } from "./localStore.ts";
import { sync } from "./sync.ts";
import { account } from "./account.ts";
import { SessionBackend } from "./cloud.ts";

export async function createDoc(partial: Partial<DrawingDoc> = {}): Promise<DrawingDoc> {
  const d = newDoc({ localOnly: false, ...partial });
  await localStore.putDoc(d);
  sync.schedule(500);
  return d;
}

export async function createFromTemplate(templateId: string): Promise<DrawingDoc> {
  const t = TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new Error("Vorlage nicht gefunden");
  const d = newDoc({ title: t.name });
  // Skelett wird beim ersten Öffnen im Editor in echte Elemente umgewandelt (braucht Textmessung im Browser)
  d.content.skeleton = toSkeleton(t.build());
  await localStore.putDoc(d);
  sync.schedule(500);
  return d;
}

export async function createFromContent(title: string, content: DrawingContent): Promise<DrawingDoc> {
  return createDoc({ title, content, elementCount: content.elements.filter((e) => !e.isDeleted).length });
}

export async function patchDoc(id: string, patch: Partial<DrawingDoc>, kind: "content" | "meta" = "meta"): Promise<DrawingDoc | null> {
  const d = await localStore.getDoc(id);
  if (!d) return null;
  const next: DrawingDoc = { ...d, ...patch, updatedAt: new Date().toISOString(), ...(kind === "content" ? { dirty: true } : { metaDirty: true }) };
  if ("title" in patch || "projectId" in patch) next.dirty = true; // Titel/Projekt laufen über das Speichern
  await localStore.putDoc(next);
  sync.schedule(800);
  return next;
}

export async function duplicateDoc(id: string): Promise<DrawingDoc> {
  const d = await localStore.getDoc(id);
  if (!d) throw new Error("Zeichnung nicht gefunden");
  return createDoc({ title: `${d.title} (Kopie)`, content: structuredClone(d.content), projectId: d.projectId, projectName: d.projectName, tags: [...d.tags], thumb: d.thumb, elementCount: d.elementCount });
}

export async function trashDoc(id: string, trashed: boolean) {
  return patchDoc(id, { deletedAt: trashed ? new Date().toISOString() : null });
}

/** Endgültig löschen: lokal sofort, in Nexus (nur Eigentümerin) wenn online */
export async function deleteForever(id: string) {
  const d = await localStore.getDoc(id);
  const b = account().backend;
  if (d && d.rev > 0 && d.role === "owner") {
    if (!(b instanceof SessionBackend)) throw new Error("Endgültiges Löschen geht nur mit Nexus-Anmeldung (Web/iPad). Lokal wurde nichts gelöscht.");
    await b.remove(id);
  }
  await localStore.deleteDoc(id);
}

export function newId() { return uuid(); }
