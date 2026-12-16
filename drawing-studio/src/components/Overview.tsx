// Dokumentübersicht: Suche, Favoriten, Projekte, Papierkorb, Vorlagen, Import.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Copy, FileJson, FolderOpen, LayoutTemplate, MoreHorizontal, Plus, RotateCcw, Search, Settings, Star, Trash2, Upload, Users, Pencil, PenLine, Folder, Lightbulb } from "lucide-react";
import type { DrawingDoc } from "../core/doc.ts";
import { toNativeFile, NATIVE_EXT } from "../core/doc.ts";
import { TEMPLATES } from "../core/templates.ts";
import { templatePreview } from "../lib/previews.ts";
import { localStore, onLocalChange } from "../lib/localStore.ts";
import { createDoc, createFromTemplate, deleteForever, duplicateDoc, patchDoc, trashDoc } from "../lib/docs.ts";
import { importFile } from "../lib/importing.ts";
import { pickFiles, saveFile, safeName, isDesktop, openExternal } from "../lib/platform.ts";
import { CONFIG } from "../config.ts";
import { Button, IconButton, Menu, Modal, toast, toastError, fmtAgo, Field } from "./ui.tsx";
import { SyncBadge, AccountChip } from "./Status.tsx";
import { SettingsDialog } from "./Dialogs.tsx";
import { account, onAccount } from "../lib/account.ts";
import { SessionBackend, type ProjectRef } from "../lib/cloud.ts";

type Filter = "all" | "fav" | "shared" | "trash" | `project:${string}`;

export function Overview({ open }: { open: (id: string) => void }) {
  const [docs, setDocs] = useState<DrawingDoc[] | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<"updated" | "title">("updated");
  const [showTemplates, setShowTemplates] = useState(false);
  const [settings, setSettings] = useState(false);
  const [rename, setRename] = useState<DrawingDoc | null>(null);
  const [projectFor, setProjectFor] = useState<DrawingDoc | null>(null);

  useEffect(() => {
    const load = () => localStore.allDocs().then(setDocs).catch((e) => { toastError(e); setDocs([]); });
    load();
    return onLocalChange(load);
  }, []);

  const projects = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of docs ?? []) if (d.projectName && !d.deletedAt) m.set(d.projectId ?? d.projectName, d.projectName);
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], "de"));
  }, [docs]);

  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (docs ?? []).filter((d) => {
      if (filter === "trash") { if (!d.deletedAt) return false; } else if (d.deletedAt) return false;
      if (filter === "fav" && !d.favorite) return false;
      if (filter === "shared" && d.role === "owner") return false;
      if (filter.startsWith("project:") && (d.projectId ?? d.projectName) !== filter.slice(8)) return false;
      if (!words.length) return true;
      const hay = `${d.title} ${d.projectName ?? ""} ${d.tags.join(" ")} ${textOf(d)}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).sort((a, b) => sort === "title" ? a.title.localeCompare(b.title, "de") : (b.favorite === a.favorite ? b.updatedAt.localeCompare(a.updatedAt) : b.favorite ? 1 : -1));
  }, [docs, q, filter, sort]);

  const create = async () => { const d = await createDoc(); open(d.id); };
  const doImport = async () => {
    const files = await pickFiles(`${NATIVE_EXT},.excalidraw,.json,application/json`, true);
    for (const f of files) {
      try {
        const d = await importFile(f);
        if (!d) { toast("Bilder bitte direkt in eine Zeichnung ziehen oder über „Bild“ einfügen.", "info"); continue; }
        toast(`„${d.title}“ importiert`, "ok");
        if (files.length === 1) open(d.id);
      } catch (e) { toastError(e, `${f.name}: `); }
    }
  };

  return (
    <div className="ds-overview">
      <header className="ds-ov-top">
        <a className="ds-back" href={isDesktop() ? CONFIG.webUrl.replace("/draw/", "/") : CONFIG.nexusUrl} title="Zurück zu Nexus" onClick={(e) => { if (isDesktop()) { e.preventDefault(); void openExternal(CONFIG.webUrl.replace("/draw/", "/")); } }}>
          <ArrowLeft size={16} /><span>Nexus</span>
        </a>
        <div className="ds-ov-brand"><span className="ds-logo" aria-hidden="true" /><div><h1>Drawing Studio</h1><small>Zeichnen, Diagramme, Wireframes</small></div></div>
        <div className="ds-spacer" />
        <SyncBadge />
        <AccountChip onOpen={() => setSettings(true)} />
        <IconButton label="Einstellungen" onClick={() => setSettings(true)}><Settings size={18} /></IconButton>
      </header>

      <main className="ds-ov-main">
        <section className="ds-ov-actions" aria-label="Neue Zeichnung">
          <button type="button" className="ds-new-card is-vault" onClick={() => { location.hash = "#/vault"; }}><Lightbulb size={22} /><span>Ideen-Vault</span><small>Ideen tippen · Mindmap · Obsidian</small></button>
          <button type="button" className="ds-new-card is-primary" onClick={create}><Plus size={22} /><span>Neue Zeichnung</span><small>leere Arbeitsfläche</small></button>
          <button type="button" className="ds-new-card" onClick={() => setShowTemplates(true)}><LayoutTemplate size={22} /><span>Aus Vorlage</span><small>{TEMPLATES.length} Vorlagen</small></button>
          <button type="button" className="ds-new-card" onClick={doImport}><Upload size={22} /><span>Importieren</span><small>.nexusdraw · .excalidraw · JSON</small></button>
          <button type="button" className="ds-new-card" onClick={() => { location.hash = "#/schreibprobe"; }}><PenLine size={22} /><span>Schreibprobe</span><small>Handschrift für Claude</small></button>
          {TEMPLATES.slice(0, 2).map((t) => (
            <button key={t.id} type="button" className="ds-new-card is-quiet" onClick={async () => open((await createFromTemplate(t.id)).id)}><span>{t.name}</span><small>{t.description}</small></button>
          ))}
        </section>

        <div className="ds-ov-bar">
          <label className="ds-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Zeichnungen durchsuchen (Titel, Projekt, Text)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Zeichnungen durchsuchen" />
          </label>
          <div className="ds-chips" role="tablist" aria-label="Filter">
            {([["all", "Alle"], ["fav", "Favoriten"], ["shared", "Geteilt mit mir"], ["trash", "Papierkorb"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "is-on" : ""} onClick={() => setFilter(k)}>{l}</button>
            ))}
            {projects.length ? (
              <select aria-label="Projekt" value={filter.startsWith("project:") ? filter : ""} onChange={(e) => setFilter((e.target.value || "all") as Filter)}>
                <option value="">Alle Projekte</option>
                {projects.map(([k, n]) => <option key={k} value={`project:${k}`}>{n}</option>)}
              </select>
            ) : null}
            <select aria-label="Sortierung" value={sort} onChange={(e) => setSort(e.target.value as "updated" | "title")}>
              <option value="updated">Zuletzt geändert</option>
              <option value="title">Name</option>
            </select>
          </div>
        </div>

        {docs === null ? <div className="ds-empty">Lädt …</div> : list.length === 0 ? (
          <div className="ds-empty">
            {filter === "trash" ? "Der Papierkorb ist leer." : q ? "Keine Zeichnung gefunden." : <>Noch keine Zeichnungen. <button type="button" className="ds-link" onClick={create}>Jetzt die erste anlegen</button></>}
          </div>
        ) : (
          <ul className="ds-grid" aria-label="Zeichnungen">
            {list.map((d) => (
              <li key={d.id} className="ds-card">
                <button type="button" className="ds-card-open" onClick={() => (d.deletedAt ? undefined : open(d.id))} aria-label={`${d.title} öffnen`} disabled={!!d.deletedAt}>
                  <div className="ds-thumb">{d.thumb ? <img src={d.thumb} alt="" loading="lazy" decoding="async" /> : <span className="ds-thumb-empty">{d.content.skeleton ? "Vorlage" : d.elementCount ? `${d.elementCount} Elemente` : "Leer"}</span>}</div>
                </button>
                <div className="ds-card-meta">
                  <div className="ds-card-title" title={d.title}>{d.title}</div>
                  <div className="ds-card-sub">
                    {d.projectName ? <span className="ds-tag"><Folder size={12} />{d.projectName}</span> : null}
                    {d.role !== "owner" ? <span className="ds-tag"><Users size={12} />{d.role === "view" ? "Nur lesen" : "Geteilt"}</span> : null}
                    <span>{fmtAgo(d.updatedAt)}</span>
                    {d.dirty && !d.localOnly ? <span className="ds-dot is-warn" title="Noch nicht synchronisiert" /> : null}
                  </div>
                </div>
                <div className="ds-card-actions">
                  {!d.deletedAt ? <IconButton label={d.favorite ? "Aus Favoriten entfernen" : "Zu Favoriten"} active={d.favorite} onClick={() => patchDoc(d.id, { favorite: !d.favorite })}><Star size={16} fill={d.favorite ? "currentColor" : "none"} /></IconButton> : null}
                  <Menu trigger={(toggle) => <IconButton label="Weitere Aktionen" onClick={toggle}><MoreHorizontal size={16} /></IconButton>} items={d.deletedAt ? [
                    { label: "Wiederherstellen", icon: <RotateCcw size={15} />, onSelect: () => trashDoc(d.id, false) },
                    { label: "Endgültig löschen", icon: <Trash2 size={15} />, danger: true, onSelect: async () => { if (confirmDelete(d)) await deleteForever(d.id).catch(toastError); } },
                  ] : [
                    { label: "Öffnen", icon: <FolderOpen size={15} />, onSelect: () => open(d.id) },
                    { label: "Umbenennen", icon: <Pencil size={15} />, onSelect: () => setRename(d), disabled: d.role === "view" },
                    { label: "Projekt zuordnen", icon: <Folder size={15} />, onSelect: () => setProjectFor(d), disabled: d.role !== "owner" },
                    { label: "Duplizieren", icon: <Copy size={15} />, onSelect: async () => { await duplicateDoc(d.id); toast("Kopie angelegt", "ok"); } },
                    { label: "Als .nexusdraw speichern", icon: <FileJson size={15} />, onSelect: () => saveFile(`${safeName(d.title)}${NATIVE_EXT}`, JSON.stringify(toNativeFile(d)), "application/json") },
                    "sep",
                    { label: d.role === "owner" ? "In den Papierkorb" : "Aus meiner Liste entfernen", icon: <Trash2 size={15} />, danger: true, onSelect: () => trashDoc(d.id, true) },
                  ]} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>

      {showTemplates ? <TemplateGallery onClose={() => setShowTemplates(false)} onPick={async (id) => { setShowTemplates(false); open((await createFromTemplate(id)).id); }} /> : null}
      {settings ? <SettingsDialog onClose={() => setSettings(false)} /> : null}
      {rename ? <RenameDialog doc={rename} onClose={() => setRename(null)} /> : null}
      {projectFor ? <ProjectDialog doc={projectFor} onClose={() => setProjectFor(null)} /> : null}
    </div>
  );
}

function confirmDelete(d: DrawingDoc) {
  return window.confirm(`„${d.title}“ endgültig löschen? Das lässt sich nicht rückgängig machen.`);
}

function textOf(d: DrawingDoc): string {
  let s = "";
  for (const e of d.content.elements) if (e.type === "text" && !e.isDeleted && typeof e.text === "string") { s += ` ${e.text}`; if (s.length > 4000) break; }
  return s;
}

export function TemplateGallery({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const cats = ["Diagramm", "Wireframe", "Overlay", "Planung"] as const;
  return (
    <Modal title="Vorlagen" onClose={onClose} wide>
      {cats.map((c) => (
        <section key={c} className="ds-tpl-section">
          <h3>{c}</h3>
          <div className="ds-tpl-grid">
            {TEMPLATES.filter((t) => t.category === c).map((t) => (
              <button key={t.id} type="button" className="ds-tpl" onClick={() => onPick(t.id)}>
                <img className="ds-tpl-thumb" src={templatePreview(t.id)} alt="" draggable={false} />
                <strong>{t.name}</strong><span>{t.description}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </Modal>
  );
}

function RenameDialog({ doc, onClose }: { doc: DrawingDoc; onClose: () => void }) {
  const [v, setV] = useState(doc.title);
  const save = async () => { await patchDoc(doc.id, { title: v.trim() || doc.title }); onClose(); };
  return (
    <Modal title="Umbenennen" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={save}>Speichern</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}><Field label="Titel"><input className="ds-input" value={v} maxLength={200} onChange={(e) => setV(e.target.value)} /></Field></form>
    </Modal>
  );
}

export function ProjectDialog({ doc, onClose, onSaved }: { doc: DrawingDoc; onClose: () => void; onSaved?: (d: DrawingDoc) => void }) {
  const [list, setList] = useState<ProjectRef[] | null>(null);
  const [pid, setPid] = useState(doc.projectId ?? "");
  const [name, setName] = useState(doc.projectName ?? "");
  useEffect(() => onAccount((a) => {
    if (a.backend instanceof SessionBackend) a.backend.projects().then(setList).catch(() => setList([]));
    else setList([]);
  }), []);
  const save = async () => {
    const p = list?.find((x) => x.id === pid);
    const d = await patchDoc(doc.id, { projectId: p ? p.id : null, projectName: p ? p.name : name.trim() || null });
    if (d) onSaved?.(d);
    onClose();
  };
  return (
    <Modal title="Projekt zuordnen" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={save}>Speichern</Button></>}>
      {list === null ? <p>Projekte werden geladen …</p> : null}
      {list?.length ? (
        <Field label="Nexus-Projekt">
          <select className="ds-input" value={pid} onChange={(e) => { setPid(e.target.value); setName(list.find((x) => x.id === e.target.value)?.name ?? ""); }}>
            <option value="">– kein Nexus-Projekt –</option>
            {list.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      ) : null}
      {!pid ? <Field label="Eigener Projektname" hint={account().mode === "session" ? "Freier Name, wenn das Projekt nicht in Nexus existiert." : "Mit Nexus-Anmeldung kannst du auch Nexus-Projekte wählen."}><input className="ds-input" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="z. B. Website-Relaunch" /></Field> : null}
    </Modal>
  );
}
