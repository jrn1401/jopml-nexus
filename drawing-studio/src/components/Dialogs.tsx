// Dialoge: Einstellungen & Konto, Export, Teilen, Text/Mermaid/JSON zu Diagramm, Versionen, Tastenkürzel.
import { useEffect, useState } from "react";
import { Check, Copy, Download, FileImage, FileJson, FileText, Key, LogIn, LogOut, RefreshCw, Trash2, Bot, Link as LinkIcon, Clipboard } from "lucide-react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { Button, Field, Modal, Segmented, Switch, toast, toastError, fmtAgo } from "./ui.tsx";
import { useAccount } from "./Status.tsx";
import { signOut, connectToken } from "../lib/account.ts";
import { SessionBackend, type TokenInfo, type VersionInfo } from "../lib/cloud.ts";
import { prefs, setPrefs, usePrefs } from "../lib/prefs.ts";
import { requestPersistence } from "../lib/localStore.ts";
import { isDesktop, openExternal } from "../lib/platform.ts";
import { CONFIG } from "../config.ts";
import type { DrawingDoc } from "../core/doc.ts";
import { copyToClipboard, downloadAs, importJson, type ExportOptions } from "../lib/exporters.ts";
import { parseDsl } from "../core/dsl.ts";
import { toSkeleton, validateDiagram } from "../core/structured.ts";
import { insertSkeleton } from "../lib/scene.ts";
import type { LayoutMode } from "../core/layout.ts";
import { checkForUpdate } from "../lib/updates.ts";
import { COMPONENT_CATEGORIES, searchComponents } from "../core/components.ts";
import { componentPreview } from "../lib/previews.ts";

type Api = ExcalidrawImperativeAPI;

// ---------------------------------------------------------------- Einstellungen & Konto
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const a = useAccount();
  const p = usePrefs();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<string>("");
  const [update, setUpdate] = useState<string>("");
  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    navigator.storage?.estimate?.().then((e) => setUsage(e.usage ? `${(e.usage / 1024 / 1024).toFixed(1)} MB belegt` : "")).catch(() => {});
  }, []);
  const connect = async () => {
    setBusy(true);
    try { await connectToken(token); setToken(""); toast("Verbunden – Zeichnungen werden synchronisiert", "ok"); }
    catch (e) { toastError(e); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Einstellungen" onClose={onClose} wide>
      <section className="ds-set">
        <h3>Konto & Synchronisierung</h3>
        <p className="ds-muted">Status: <strong>{a.mode === "local" ? "Nur auf diesem Gerät" : a.label}</strong>{a.error ? ` – ${a.error}` : ""}</p>
        {a.mode === "local" && !isDesktop() ? (
          <p><Button variant="primary" onClick={() => { location.href = CONFIG.nexusUrl; }}><LogIn size={16} />In Nexus anmelden</Button> <span className="ds-muted">Danach hier über „Drawing Studio“ zurückkehren – die Anmeldung gilt automatisch.</span></p>
        ) : null}
        {a.mode !== "session" ? (
          <form className="ds-row" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
            <Field label={isDesktop() ? "Mit Nexus verbinden (Zugangsschlüssel)" : "Oder mit Zugangsschlüssel verbinden"} hint="Schlüssel erstellst du in Drawing Studio im Browser unter Einstellungen › Zugangsschlüssel (nxd_…).">
              <input className="ds-input mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="nxd_…" autoComplete="off" spellCheck={false} />
            </Field>
            <Button variant="primary" type="submit" disabled={busy || !token.trim()}>Verbinden</Button>
          </form>
        ) : null}
        {a.mode !== "local" ? <p><Button variant="ghost" onClick={() => void signOut()}><LogOut size={16} />{a.mode === "token" ? "Schlüssel entfernen" : "Abmelden"}</Button></p> : null}
      </section>

      {a.backend instanceof SessionBackend ? <TokenSection backend={a.backend} /> : null}

      <section className="ds-set">
        <h3>Stift & Eingabe</h3>
        <Segmented label="Eingabe" value={p.penMode} onChange={(v) => setPrefs({ penMode: v })} options={[
          { value: "auto", label: "Automatisch" }, { value: "pen", label: "Nur Stift zeichnet" }, { value: "touch", label: "Finger zeichnet auch" }]} />
        <p className="ds-muted">„Nur Stift zeichnet“: mit dem Apple Pencil zeichnen, mit dem Finger verschieben und zoomen (Handballen-Schutz). „Automatisch“ schaltet das ein, sobald ein Stift erkannt wird.</p>
        <h3>Standard für neue Elemente</h3>
        <div className="ds-row">
          <Segmented label="Stil" value={String(p.defaultRoughness) as "0" | "1" | "2"} onChange={(v) => setPrefs({ defaultRoughness: Number(v) as 0 | 1 | 2 })} options={[{ value: "0", label: "Klar" }, { value: "1", label: "Skizze" }, { value: "2", label: "Locker" }]} />
          <Segmented label="Schrift" value={String(p.defaultFont)} onChange={(v) => setPrefs({ defaultFont: Number(v) })} options={[{ value: "6", label: "Sans" }, { value: "5", label: "Handschrift" }, { value: "8", label: "Code" }]} />
        </div>
      </section>

      <section className="ds-set">
        <h3>Gerät</h3>
        <p className="ds-muted">Speicher: {persisted ? "dauerhaft (wird nicht automatisch geleert)" : "kann vom Browser geleert werden"} {usage ? `· ${usage}` : ""}</p>
        <div className="ds-row">
          {!persisted ? <Button onClick={async () => setPersisted(await requestPersistence())}>Dauerhaft speichern erlauben</Button> : null}
          <Button onClick={() => { setPrefs({ onboardingDone: false }); toast("Die Einführung erscheint beim nächsten Öffnen einer Zeichnung.", "ok"); }}>Einführung erneut zeigen</Button>
        </div>
      </section>

      <section className="ds-set">
        <h3>Über</h3>
        <p className="ds-muted">Nexus Drawing Studio {CONFIG.version} ({__BUILD__}) · {isDesktop() ? "Desktop-App" : "Web-App"} · Zeichen-Engine: Excalidraw 0.18 (MIT) · Symbole: Lucide (ISC)</p>
        {isDesktop() ? (
          <div className="ds-row">
            <Button onClick={async () => { setUpdate("Prüfe …"); try { const u = await checkForUpdate(); setUpdate(u ? `Neue Version ${u.version} verfügbar` : "Du hast die neueste Version."); if (u) void openExternal(u.url); } catch (e) { setUpdate(e instanceof Error ? e.message : String(e)); } }}><RefreshCw size={16} />Nach Updates suchen</Button>
            <span className="ds-muted">{update}</span>
          </div>
        ) : null}
      </section>
    </Modal>
  );
}

function TokenSection({ backend }: { backend: SessionBackend }) {
  const [list, setList] = useState<TokenInfo[] | null>(null);
  const [name, setName] = useState("Claude");
  const [write, setWrite] = useState(false);
  const [days, setDays] = useState(90);
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const load = () => backend.tokens().then(setList).catch((e) => { setErr(e.message); setList([]); });
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- einmal beim Öffnen laden
  const create = async () => {
    try { const r = await backend.createToken(name, write ? ["read", "write"] : ["read"], days); setFresh(r.token); void load(); }
    catch (e) { toastError(e); }
  };
  return (
    <section className="ds-set">
      <h3><Key size={16} /> Zugangsschlüssel für Desktop-App und Claude (MCP)</h3>
      <p className="ds-muted">Ein Schlüssel erlaubt einem Programm, deine Zeichnungen zu lesen (und optional anzulegen/zu ändern). Löschen ist damit nie möglich. Schlüssel werden nur verschlüsselt (Hash) gespeichert und laufen ab.</p>
      {err ? <p className="ds-warn">{err}</p> : null}
      <form className="ds-row" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <Field label="Name"><input className="ds-input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Gültig"><select className="ds-input" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 Tage</option><option value={30}>30 Tage</option><option value={90}>90 Tage</option><option value={365}>1 Jahr</option></select></Field>
        <Switch checked={write} onChange={setWrite} label="Darf anlegen & ändern" />
        <Button variant="primary" type="submit">Schlüssel erstellen</Button>
      </form>
      {fresh ? (
        <div className="ds-secret">
          <p><strong>Jetzt kopieren – der Schlüssel wird nur einmal angezeigt.</strong></p>
          <code className="mono">{fresh}</code>
          <Button onClick={() => { void navigator.clipboard.writeText(fresh); toast("Kopiert", "ok"); }}><Copy size={15} />Kopieren</Button>
        </div>
      ) : null}
      <ul className="ds-list">
        {(list ?? []).map((t) => (
          <li key={t.id} className={t.revoked_at || new Date(t.expires_at) < new Date() ? "is-off" : ""}>
            <span className="mono">{t.prefix}…</span><strong>{t.name}</strong><span>{t.scopes.includes("write") ? "lesen + schreiben" : "nur lesen"}</span>
            <span className="ds-muted">{t.revoked_at ? "widerrufen" : `bis ${new Date(t.expires_at).toLocaleDateString("de-DE")}`}{t.last_used_at ? ` · zuletzt ${fmtAgo(t.last_used_at)}` : ""}</span>
            {!t.revoked_at ? <Button variant="ghost" onClick={async () => { await backend.revokeToken(t.id).catch(toastError); void load(); }}><Trash2 size={14} />Widerrufen</Button> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- Export
export function ExportDialog({ api, doc, onClose }: { api: Api; doc: DrawingDoc; onClose: () => void }) {
  const hasSel = Object.keys(api.getAppState().selectedElementIds).length > 0;
  const [o, setO] = useState<ExportOptions>({ selectionOnly: false, background: true, dark: false, scale: 2 });
  const run = async (kind: Parameters<typeof downloadAs>[2]) => {
    try { if (await downloadAs(api, doc, kind, o)) toast("Exportiert", "ok"); } catch (e) { toastError(e, "Export fehlgeschlagen: "); }
  };
  const copy = async (kind: "png" | "svg" | "json" | "md") => {
    try { await copyToClipboard(api, doc, kind, o); toast(kind === "md" ? "Für Claude kopiert – einfach in den Chat einfügen" : "In die Zwischenablage kopiert", "ok"); } catch (e) { toastError(e); }
  };
  return (
    <Modal title="Exportieren" onClose={onClose} wide>
      <div className="ds-row">
        {hasSel ? <Switch checked={!!o.selectionOnly} onChange={(v) => setO({ ...o, selectionOnly: v })} label="Nur Auswahl" /> : null}
        <Switch checked={o.background !== false} onChange={(v) => setO({ ...o, background: v })} label="Hintergrund" />
        <Switch checked={!!o.dark} onChange={(v) => setO({ ...o, dark: v })} label="Dunkel" />
        <Segmented label="Auflösung" value={String(o.scale)} onChange={(v) => setO({ ...o, scale: Number(v) })} options={[{ value: "1", label: "1×" }, { value: "2", label: "2×" }, { value: "3", label: "3×" }]} />
      </div>
      <h3>Bild & Dokument</h3>
      <div className="ds-export-grid">
        <button type="button" className="ds-export" onClick={() => run("png")}><FileImage size={20} /><strong>PNG</strong><span>Bild, z. B. für Chats</span></button>
        <button type="button" className="ds-export" onClick={() => run("svg")}><FileImage size={20} /><strong>SVG</strong><span>Vektor, verlustfrei</span></button>
        <button type="button" className="ds-export" onClick={() => run("pdf")}><FileText size={20} /><strong>PDF</strong><span>jede Seite (Frame) eine PDF-Seite</span></button>
        <button type="button" className="ds-export" onClick={() => run("native")}><FileJson size={20} /><strong>.nexusdraw</strong><span>bearbeitbar, mit Ebenen</span></button>
        <button type="button" className="ds-export" onClick={() => run("excalidraw")}><FileJson size={20} /><strong>.excalidraw</strong><span>für excalidraw.com</span></button>
      </div>
      <h3><Bot size={16} /> Für Claude</h3>
      <p className="ds-muted">Das strukturierte Format beschreibt Elemente, Positionen, Größen, Verbindungen, Beschriftungen, Gruppen, Ebenen und Seiten – Claude versteht es ohne Bild. Am besten zusätzlich das PNG mitschicken.</p>
      <div className="ds-export-grid">
        <button type="button" className="ds-export is-accent" onClick={() => copy("md")}><Clipboard size={20} /><strong>Für Claude kopieren</strong><span>Gliederung + JSON als Text</span></button>
        <button type="button" className="ds-export" onClick={() => copy("png")}><Copy size={20} /><strong>Bild kopieren</strong><span>PNG in die Zwischenablage</span></button>
        <button type="button" className="ds-export" onClick={() => run("json")}><Download size={20} /><strong>nexus-diagram.json</strong><span>strukturiert, Datei</span></button>
        <button type="button" className="ds-export" onClick={() => run("md")}><Download size={20} /><strong>Markdown</strong><span>Briefing-Datei für Claude Code</span></button>
        <button type="button" className="ds-export" onClick={() => copy("svg")}><Copy size={20} /><strong>SVG kopieren</strong><span>als Text</span></button>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- Teilen
export function ShareDialog({ doc, onClose, onChanged }: { doc: DrawingDoc; onClose: () => void; onChanged: (patch: Partial<DrawingDoc>) => void }) {
  const a = useAccount();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"view" | "edit">("view");
  const [shares, setShares] = useState<{ user_id: string; email: string; role: string }[]>([]);
  const [link, setLink] = useState<string | null>(doc.shareToken);
  const b = a.backend instanceof SessionBackend ? a.backend : null;
  const synced = doc.rev > 0;
  const load = () => { if (b && synced && doc.role === "owner") b.shares(doc.id).then(setShares).catch(() => {}); };
  useEffect(load, [b, synced]); // eslint-disable-line react-hooks/exhaustive-deps -- neu laden, sobald angemeldet/synchronisiert
  const url = link ? `${CONFIG.webUrl}#/v/${link}` : null;
  if (!b) return (
    <Modal title="Teilen" onClose={onClose}>
      <p>Zum Teilen bitte im Browser mit Nexus anmelden. {isDesktop() ? "In der Desktop-App kannst du als Datei exportieren (.nexusdraw, PNG, PDF)." : ""}</p>
    </Modal>
  );
  if (doc.role !== "owner") return <Modal title="Teilen" onClose={onClose}><p>Diese Zeichnung wurde mit dir geteilt. Nur die Eigentümerin kann weitere Personen einladen.</p></Modal>;
  if (!synced) return <Modal title="Teilen" onClose={onClose}><p>Die Zeichnung wird gerade zum ersten Mal hochgeladen. Bitte gleich noch einmal öffnen.</p></Modal>;
  return (
    <Modal title="Teilen" onClose={onClose}>
      <p className="ds-muted">Zeichnungen sind privat. Nur Personen, die du hier einlädst, sehen sie.</p>
      <form className="ds-row" onSubmit={async (e) => {
        e.preventDefault();
        try { const r = await b.share(doc.id, email, role); toast(r.pending ? "Eingeladen. Falls es noch kein Nexus-Konto mit dieser E-Mail gibt, erscheint die Zeichnung nicht." : "Freigegeben", "ok"); setEmail(""); load(); }
        catch (er) { toastError(er); }
      }}>
        <Field label="E-Mail (Nexus-Konto)"><input className="ds-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@beispiel.de" /></Field>
        <Segmented label="Recht" value={role} onChange={setRole} options={[{ value: "view", label: "Ansehen" }, { value: "edit", label: "Bearbeiten" }]} />
        <Button variant="primary" type="submit">Einladen</Button>
      </form>
      <ul className="ds-list">
        {shares.map((s) => (
          <li key={s.user_id}><strong>{s.email}</strong><span>{s.role === "edit" ? "kann bearbeiten" : "kann ansehen"}</span>
            <Button variant="ghost" onClick={async () => { await b.unshare(doc.id, s.user_id).catch(toastError); load(); }}>Entfernen</Button></li>
        ))}
      </ul>
      <h3><LinkIcon size={16} /> Link zum Ansehen</h3>
      <Switch checked={!!link} onChange={async (on) => { try { const t = await b.setLink(doc.id, on); setLink(t); onChanged({ shareToken: t }); } catch (e) { toastError(e); } }} label="Jeder mit dem Link kann ansehen (ohne Anmeldung, nur lesen)" />
      {url ? <div className="ds-row"><input className="ds-input mono" readOnly value={url} onFocus={(e) => e.currentTarget.select()} /><Button onClick={() => { void navigator.clipboard.writeText(url); toast("Link kopiert", "ok"); }}><Copy size={15} />Kopieren</Button></div> : null}
    </Modal>
  );
}

// ---------------------------------------------------------------- Text / Mermaid / JSON → Diagramm
const EXAMPLE = `START -> LOGIN -> DASHBOARD
DASHBOARD -> EINSTELLUNGEN
DASHBOARD -> PROJEKTE
PROJEKTE -> PROJEKTDETAILS`;

export function DiagramDialog({ api, layer, onClose }: { api: Api; layer?: string; onClose: () => void }) {
  const [tab, setTab] = useState<"text" | "mermaid" | "json">("text");
  const [src, setSrc] = useState(EXAMPLE);
  const [mermaid, setMermaid] = useState("flowchart TD\n  A[Start] --> B{Eingeloggt?}\n  B -->|ja| C[Dashboard]\n  B -->|nein| D[Login]\n  D --> C");
  const [json, setJson] = useState("");
  const [layout, setLayout] = useState<LayoutMode>("down");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const insert = async () => {
    setErr(""); setBusy(true);
    try {
      if (tab === "text") {
        const hasLayout = /^\s*layout\s*:/im.test(src);
        const { diagram, warnings } = parseDsl(src, layout);
        if (!hasLayout) diagram.layout = /^\s*[-*•]\s/m.test(src) ? (layout === "down" ? "mindmap" : layout) : layout;
        if (!diagram.elements.length) throw new Error(warnings.join("\n") || "Keine Elemente erkannt.");
        insertSkeleton(api, toSkeleton(diagram), { layer });
        if (warnings.length) toast(warnings.join(" "), "info");
      } else if (tab === "mermaid") {
        const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
        const { elements, files } = await parseMermaidToExcalidraw(mermaid, { themeVariables: { fontSize: "18px" } } as never);
        if (files) api.addFiles(Object.values(files) as never);
        insertSkeleton(api, elements as never, { layer });
      } else {
        const parsed = JSON.parse(json);
        const v = validateDiagram(parsed);
        if (!v.ok) {
          // vielleicht eine komplette Datei (.nexusdraw / .excalidraw)
          const r = importJson(parsed);
          if (r.kind === "scene" && r.content) { const els = convertToExcalidrawElements(r.content.elements as never); insertSkeleton(api, els as never, { layer, keepPosition: false }); }
          else throw new Error(v.errors.join("\n"));
        } else insertSkeleton(api, toSkeleton(v.diagram), { layer });
      }
      api.scrollToContent(undefined, { fitToContent: true, animate: true });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };
  return (
    <Modal title="Diagramm aus Text erstellen" onClose={onClose} wide footer={<><span className="ds-muted ds-grow">Alles wird zu normalen, bearbeitbaren Formen und Pfeilen.</span><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" onClick={insert} disabled={busy}>{busy ? "Erstelle …" : <><Check size={16} />Einfügen</>}</Button></>}>
      <Segmented label="Eingabe" value={tab} onChange={setTab} options={[{ value: "text", label: "Einfacher Text" }, { value: "mermaid", label: "Mermaid" }, { value: "json", label: "JSON von Claude" }]} />
      {tab === "text" ? (
        <>
          <div className="ds-dsl-help">
            <code>A -&gt; B</code> Pfeil · <code>A &lt;-&gt; B</code> Doppelpfeil · <code>A -- B</code> Linie · <code>A ..&gt; B</code> gestrichelt · <code>A ~&gt; B</code> gebogen · <code>A -&gt; B : Text</code> Beschriftung<br />
            <code>[Rechteck]</code> <code>(Abgerundet)</code> <code>((Kreis))</code> <code>{"{Raute}"}</code> <code>&lt;Dreieck&gt;</code> <code>!Notiz!</code> · eingerückte Liste mit „- “ → Mindmap/Baum
          </div>
          <textarea className="ds-input ds-code" rows={10} value={src} onChange={(e) => setSrc(e.target.value)} spellCheck={false} aria-label="Diagramm als Text" />
          <Segmented label="Anordnung" value={layout} onChange={setLayout} options={[{ value: "down", label: "Ablauf ↓" }, { value: "right", label: "Ablauf →" }, { value: "tree", label: "Baum" }, { value: "mindmap", label: "Mindmap" }]} />
        </>
      ) : tab === "mermaid" ? (
        <textarea className="ds-input ds-code" rows={12} value={mermaid} onChange={(e) => setMermaid(e.target.value)} spellCheck={false} aria-label="Mermaid-Code" />
      ) : (
        <>
          <p className="ds-muted">Füge hier JSON im Format <code>nexus-diagram</code> ein (z. B. von Claude erzeugt – siehe DRAWING_STUDIO_CLAUDE_INTEGRATION.md). Fehlende Positionen werden automatisch angeordnet.</p>
          <textarea className="ds-input ds-code" rows={12} value={json} onChange={(e) => setJson(e.target.value)} spellCheck={false} placeholder={'{ "format": "nexus-diagram", "version": 1, "elements": [ { "id": "a", "type": "rectangle", "label": "Start" } ], "connections": [] }'} aria-label="JSON" />
        </>
      )}
      {err ? <pre className="ds-error" role="alert">{err}</pre> : null}
    </Modal>
  );
}

// ---------------------------------------------------------------- Versionen
export function VersionsDialog({ doc, onClose, onRestored }: { doc: DrawingDoc; onClose: () => void; onRestored: () => void }) {
  const a = useAccount();
  const [list, setList] = useState<VersionInfo[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!a.backend || doc.rev === 0) { setList([]); return; }
    a.backend.versions(doc.id).then(setList).catch((e) => { setErr(e.message); setList([]); });
  }, [a.backend, doc.id, doc.rev]);
  const b = a.backend instanceof SessionBackend ? a.backend : null;
  const reasons: Record<string, string> = { auto: "Automatisch", manual: "Manuell gespeichert", conflict: "Vor Zusammenführung", restore: "Wiederhergestellt", api: "Über Schlüssel/Claude" };
  return (
    <Modal title="Versionen" onClose={onClose}>
      {!a.backend ? <p>Versionen werden in Nexus gespeichert. Bitte anmelden. Lokal ist immer der letzte Stand gesichert.</p> : null}
      {err ? <p className="ds-warn">{err}</p> : null}
      {list === null ? <p>Lädt …</p> : list.length === 0 && a.backend ? <p className="ds-muted">Noch keine Versionen. Mit Strg+S speicherst du eine benannte Version.</p> : null}
      <ul className="ds-list">
        {(list ?? []).map((v) => (
          <li key={v.id}><strong>{new Date(v.created_at).toLocaleString("de-DE")}</strong><span>{reasons[v.reason] ?? v.reason}</span><span className="ds-muted">{v.element_count} Elemente · Rev. {v.rev}</span>
            {b && doc.role !== "view" ? <Button variant="ghost" onClick={async () => {
              if (!window.confirm("Diesen Stand wiederherstellen? Der aktuelle Stand bleibt als Version erhalten.")) return;
              try { await b.restore(v.id); toast("Version wiederhergestellt", "ok"); onRestored(); onClose(); } catch (e) { toastError(e); }
            }}>Wiederherstellen</Button> : null}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

// ---------------------------------------------------------------- Tastenkürzel
export const SHORTCUTS: [string, string][] = [
  ["V / 1", "Auswahl"], ["H", "Hand (verschieben)"], ["P / 7", "Stift"], ["E / 0", "Radierer"], ["R / 2", "Rechteck"], ["D / 3", "Raute"], ["O / 4", "Ellipse"],
  ["A / 5", "Pfeil"], ["L / 6", "Linie"], ["T / 8", "Text"], ["F", "Seite (Frame)"], ["K", "Laserpointer"], ["9", "Bild einfügen"],
  ["Strg+K", "Befehlsmenü"], ["Strg+S", "Version speichern"], ["Strg+Z / Strg+Y", "Rückgängig / Wiederholen"], ["Strg+D", "Duplizieren"], ["Strg+G / Strg+Umschalt+G", "Gruppieren / Lösen"],
  ["Strg+C / Strg+V", "Kopieren / Einfügen"], ["Strg+Umschalt+L", "Objekt sperren"], ["Strg+F", "In Zeichnung suchen"], ["Strg+Umschalt+E", "Exportieren"], ["Alt+Umschalt+A", "Auto-Layout"],
  ["Strg+] / Strg+[", "Nach vorne / hinten"], ["Umschalt+1", "Alles einpassen"], ["Strg + / Strg −", "Zoomen"], ["Leertaste ziehen", "Arbeitsfläche verschieben"], ["Strg+'", "Raster ein/aus"], ["Alt+P", "Präsentieren"], ["?", "Diese Übersicht"],
];
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Tastenkürzel" onClose={onClose} wide>
      <dl className="ds-keys">{SHORTCUTS.map(([k, v]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>)}</dl>
      <p className="ds-muted">Auf dem iPad: mit zwei Fingern zoomen und verschieben, mit dem Pencil zeichnen. Lange drücken öffnet das Kontextmenü.</p>
    </Modal>
  );
}

export const prefsSnapshot = prefs;

/** Komponentenbibliothek: fertige Bausteine suchen und in die Bildmitte einfügen. */
export function ComponentsDialog({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const list = searchComponents(q);
  return (
    <Modal title="Komponenten" onClose={onClose} wide>
      <input className="ds-input" type="search" placeholder="Komponente suchen …" aria-label="Komponente suchen" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      {COMPONENT_CATEGORIES.map((c) => {
        const items = list.filter((x) => x.category === c);
        if (!items.length) return null;
        return (
          <section key={c} className="ds-tpl-section">
            <h3>{c}</h3>
            <div className="ds-tpl-grid">
              {items.map((x) => <button key={x.id} type="button" className="ds-tpl" onClick={() => onPick(x.id)}><img className="ds-tpl-thumb is-small" src={componentPreview(x.id)} alt="" draggable={false} /><strong>{x.name}</strong></button>)}
            </div>
          </section>
        );
      })}
      {!list.length ? <p className="ds-muted">Keine Komponente gefunden.</p> : null}
      <p className="ds-muted">Eigene Bausteine: Elemente auswählen und in der Seitenleiste unter „Bibliothek“ hinzufügen.</p>
    </Modal>
  );
}
