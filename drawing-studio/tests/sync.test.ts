// Integrationstests für den Abgleich: echte IndexedDB-Logik (fake-indexeddb) + Test-Server,
// der die Regeln von nx_draw_save nachbildet (Revision prüfen, bei Konflikt Serverstand liefern).
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { SyncEngine } from "../src/lib/sync.ts";
import { localStore } from "../src/lib/localStore.ts";
import { CloudError, type Backend, type RemoteDoc, type RemoteMeta, type SaveArgs, type SaveResult } from "../src/lib/cloud.ts";
import { emptyContent, newDoc, type DrawingContent, type DrawingDoc } from "../src/core/doc.ts";
import type { RawElement } from "../src/core/structured.ts";

type V = RawElement & { version: number; versionNonce: number; x: number };
const el = (id: string, version: number, x = 0, nonce = 1): V => ({ id, type: "rectangle", x, y: 0, width: 10, height: 10, version, versionNonce: nonce }) as V;
const content = (els: V[]): DrawingContent => ({ ...emptyContent(), elements: els });
const now = () => new Date().toISOString();

class FakeServer implements Backend {
  readonly kind: "session" | "token";
  docs = new Map<string, RemoteDoc>();
  offline = false;
  saves = 0;
  /** wird vor der Antwort auf save() ausgeführt (z. B. „Nutzer zeichnet während des Hochladens weiter“) */
  duringSave: (() => Promise<void>) | null = null;
  constructor(kind: "session" | "token" = "session") { this.kind = kind; }
  canWrite() { return true; }
  async who() { return { label: "Test", userId: "u1", scopes: ["read", "write"] }; }
  private check() { if (this.offline) throw new CloudError("Server nicht erreichbar", "offline"); }
  async list(): Promise<RemoteMeta[]> {
    this.check();
    return [...this.docs.values()].map(({ content: _c, ...m }) => m);
  }
  async get(id: string): Promise<RemoteDoc> {
    this.check();
    const d = this.docs.get(id);
    if (!d) throw new CloudError("nicht gefunden", "missing");
    return structuredClone(d);
  }
  async versions() { return []; }
  async save(a: SaveArgs): Promise<SaveResult> {
    this.check();
    this.saves++;
    if (this.duringSave) { const f = this.duringSave; this.duringSave = null; await f(); }
    const cur = this.docs.get(a.id);
    if (cur && cur.rev !== a.baseRev && !a.force) return { conflict: true, rev: cur.rev, title: cur.title, content: structuredClone(cur.content), updated_at: cur.updated_at };
    const rev = (cur?.rev ?? 0) + 1;
    const t = now();
    this.docs.set(a.id, {
      id: a.id, title: a.title, project_id: a.projectId, project_name: a.projectName, favorite: cur?.favorite ?? false, tags: cur?.tags ?? [],
      rev, updated_at: t, created_at: cur?.created_at ?? t, element_count: a.elementCount, thumb: a.thumb, deleted_at: cur?.deleted_at ?? null,
      owner_id: "u1", role: "owner", share_token: null, content: structuredClone(a.content),
    });
    return { ok: true, rev, updated_at: t };
  }
  /** Ein anderes Gerät speichert direkt auf dem Server */
  otherDevice(id: string, els: V[], title?: string) {
    const cur = this.docs.get(id)!;
    this.docs.set(id, { ...cur, rev: cur.rev + 1, title: title ?? cur.title, content: content(els), updated_at: now() });
  }
}

async function put(partial: Partial<DrawingDoc>) {
  const d = newDoc(partial);
  await localStore.putDoc(d);
  return d;
}
const versionOf = (d: { content: DrawingContent } | undefined, id: string) => (d?.content.elements.find((e) => e.id === id) as V | undefined)?.version;

let server: FakeServer;
let engine: SyncEngine;
beforeEach(async () => {
  await localStore.reset();
  server = new FakeServer();
  engine = new SyncEngine();
  engine.backend = server;
});

describe("Hochladen", () => {
  it("lädt eine neue lokale Zeichnung hoch und markiert sie als gespeichert", async () => {
    const d = await put({ title: "Neu", content: content([el("a", 1)]) });
    await engine.run();
    const local = await localStore.getDoc(d.id);
    expect(local?.dirty).toBe(false);
    expect(local?.rev).toBe(1);
    expect(server.docs.get(d.id)?.title).toBe("Neu");
    expect(engine.state.status).toBe("synced");
  });

  it("lädt Zeichnungen mit Nur-Lese-Rolle oder „nur lokal“ nie hoch", async () => {
    await put({ role: "view", content: content([el("a", 1)]) });
    await put({ localOnly: true, content: content([el("b", 1)]) });
    await engine.run();
    expect(server.saves).toBe(0);
  });

  it("bleibt „ungespeichert“, wenn während des Hochladens weitergezeichnet wurde", async () => {
    const d = await put({ content: content([el("a", 1)]) });
    server.duringSave = async () => {
      const cur = (await localStore.getDoc(d.id))!;
      await localStore.putDoc({ ...cur, content: content([el("a", 1), el("b", 1)]), dirty: true });
    };
    await engine.run();
    let local = await localStore.getDoc(d.id);
    expect(local?.dirty).toBe(true);
    expect(local?.content.elements).toHaveLength(2);
    await engine.run();
    local = await localStore.getDoc(d.id);
    expect(local?.dirty).toBe(false);
    expect(server.docs.get(d.id)?.content.elements).toHaveLength(2);
  });
});

describe("Herunterladen", () => {
  it("holt neue Zeichnungen anderer Geräte", async () => {
    const other = newDoc({ title: "Vom iPad" });
    await server.save({ id: other.id, baseRev: 0, title: other.title, content: content([el("x", 3)]), thumb: null, projectId: null, projectName: null, elementCount: 1 });
    await engine.run();
    const local = await localStore.getDoc(other.id);
    expect(local?.title).toBe("Vom iPad");
    expect(local?.dirty).toBe(false);
    expect(versionOf(local, "x")).toBe(3);
  });

  it("übernimmt neuere Serverstände, wenn lokal nichts offen ist, und meldet sie dem Editor", async () => {
    const d = await put({ content: content([el("a", 1)]) });
    await engine.run();
    server.otherDevice(d.id, [el("a", 5, 99)], "Umbenannt");
    const seen: string[] = [];
    engine.onDoc((doc, reason) => seen.push(`${doc.id}:${reason}`));
    await engine.run();
    const local = await localStore.getDoc(d.id);
    expect(versionOf(local, "a")).toBe(5);
    expect(local?.title).toBe("Umbenannt");
    expect(seen).toEqual([`${d.id}:remote`]);
  });
});

describe("Konflikte – nichts geht verloren, nichts Neueres wird überschrieben", () => {
  it("führt gleichzeitige Änderungen an verschiedenen Elementen zusammen", async () => {
    const d = await put({ content: content([el("a", 1), el("b", 1)]) });
    await engine.run();
    // anderes Gerät ändert b, dieses Gerät ändert a (offline weitergearbeitet)
    server.otherDevice(d.id, [el("a", 1), el("b", 2, 50)]);
    const cur = (await localStore.getDoc(d.id))!;
    await localStore.putDoc({ ...cur, content: content([el("a", 2, 70), el("b", 1)]), dirty: true });
    const merged: string[] = [];
    engine.onDoc((_doc, reason) => merged.push(reason));
    await engine.run();
    const local = await localStore.getDoc(d.id);
    const remote = server.docs.get(d.id)!;
    for (const doc of [local!, remote]) {
      expect(versionOf(doc, "a")).toBe(2);
      expect(versionOf(doc, "b")).toBe(2);
    }
    expect(local?.dirty).toBe(false);
    expect(local?.rev).toBe(remote.rev);
    expect(remote.rev).toBe(3);
    expect(merged).toContain("merged");
  });

  it("ein älterer lokaler Stand überschreibt keinen neueren Serverstand desselben Elements", async () => {
    const d = await put({ content: content([el("a", 1)]) });
    await engine.run();
    server.otherDevice(d.id, [el("a", 9, 500)]);
    const cur = (await localStore.getDoc(d.id))!;
    await localStore.putDoc({ ...cur, content: content([el("a", 3, 10)]), dirty: true });
    await engine.run();
    expect(versionOf(server.docs.get(d.id), "a")).toBe(9);
    expect((server.docs.get(d.id)!.content.elements[0] as V).x).toBe(500);
    expect(versionOf(await localStore.getDoc(d.id), "a")).toBe(9);
  });

  it("lokal gelöschte Elemente bleiben gelöscht, neue Elemente des anderen Geräts bleiben erhalten", async () => {
    const d = await put({ content: content([el("a", 1), el("b", 1)]) });
    await engine.run();
    server.otherDevice(d.id, [el("a", 1), el("b", 1), el("c", 1)]);
    const cur = (await localStore.getDoc(d.id))!;
    await localStore.putDoc({ ...cur, content: content([{ ...el("a", 2), isDeleted: true } as V, el("b", 1)]), dirty: true });
    await engine.run();
    const els = server.docs.get(d.id)!.content.elements;
    expect(els.find((e) => e.id === "a")?.isDeleted).toBe(true);
    expect(els.some((e) => e.id === "c")).toBe(true);
  });
});

describe("Offline und Löschen", () => {
  it("offline: Status „offline“, Änderungen bleiben lokal und werden später hochgeladen", async () => {
    const d = await put({ content: content([el("a", 1)]) });
    server.offline = true;
    await engine.run();
    expect(engine.state.status).toBe("offline");
    expect((await localStore.getDoc(d.id))?.dirty).toBe(true);
    server.offline = false;
    await engine.run();
    expect(engine.state.status).toBe("synced");
    expect((await localStore.getDoc(d.id))?.dirty).toBe(false);
  });

  it("auf dem Server gelöschte Zeichnungen verschwinden lokal – außer es gibt ungespeicherte Änderungen", async () => {
    const a = await put({ title: "A", content: content([el("a", 1)]) });
    const b = await put({ title: "B", content: content([el("b", 1)]) });
    await engine.run();
    server.docs.delete(a.id);
    server.docs.delete(b.id);
    const cur = (await localStore.getDoc(b.id))!;
    await localStore.putDoc({ ...cur, content: content([el("b", 2)]), dirty: true });
    server.offline = false;
    // B ist dirty: wird neu hochgeladen statt gelöscht
    await engine.run();
    expect(await localStore.getDoc(a.id)).toBeUndefined();
    expect(await localStore.getDoc(b.id)).toBeDefined();
  });

  it("mit Zugangsschlüssel (Desktop/MCP) wird lokal nie etwas wegen fehlender Serverliste gelöscht", async () => {
    server = new FakeServer("token");
    engine.backend = server;
    const a = await put({ content: content([el("a", 1)]) });
    await engine.run();
    server.docs.clear();
    await engine.run();
    expect(await localStore.getDoc(a.id)).toBeDefined();
  });
});

describe("Beschädigte lokale Einträge", () => {
  it("überspringt null/kaputte Einträge und holt die Zeichnung vom Server neu", async () => {
    // Server hat die Zeichnung; lokal liefert der Browser für denselben Eintrag nur null (z. B. Chrome nach Absturz)
    const d = await put({ title: "Mindmap", content: content([el("a", 1)]) });
    await engine.run();
    const proto = IDBObjectStore.prototype as unknown as { getAll: (...a: unknown[]) => IDBRequest; get: (...a: unknown[]) => IDBRequest };
    const origAll = proto.getAll, origGet = proto.get;
    let broken = true;
    proto.getAll = function (this: IDBObjectStore, ...a: unknown[]) {
      const r = origAll.apply(this, a);
      if (this.name === "docs") r.addEventListener("success", () => { if (broken) Object.defineProperty(r, "result", { value: [null, { id: d.id }] }); }, { once: true });
      return r;
    };
    proto.get = function (this: IDBObjectStore, ...a: unknown[]) {
      const r = origGet.apply(this, a);
      if (this.name === "docs") r.addEventListener("success", () => { if (broken) Object.defineProperty(r, "result", { value: null }); }, { once: true });
      return r;
    };
    try {
      expect(await localStore.allDocs()).toEqual([]);
      expect(await localStore.getDoc(d.id)).toBeUndefined();
      await engine.run(); // darf nicht abstürzen; holt die Zeichnung neu
      expect(engine.state.status).toBe("synced");
    } finally { broken = false; proto.getAll = origAll; proto.get = origGet; }
    const healed = await localStore.getDoc(d.id);
    expect(healed?.title).toBe("Mindmap");
    expect(versionOf(healed, "a")).toBe(1);
  });
});
