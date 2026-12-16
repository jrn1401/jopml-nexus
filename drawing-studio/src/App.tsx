// Drawing Studio – Routing (#/ Übersicht, #/d/<id> Zeichnung, #/v/<token> öffentlicher Nur-Lese-Link).
import { Component, useEffect, useState, type ReactNode } from "react";
import { Overview } from "./components/Overview.tsx";
import { Editor } from "./components/Editor.tsx";
import { Handwriting } from "./components/Handwriting.tsx";
import { Vault } from "./components/Vault.tsx";
import { Toaster, Button, toast, toastError } from "./components/ui.tsx";
import { listenDesktopFiles } from "./lib/importing.ts";
import { initAccount } from "./lib/account.ts";
import { publicDrawing } from "./lib/cloud.ts";
import { newDoc, sanitizeContent, type DrawingDoc, toNativeFile } from "./core/doc.ts";
import { localStore } from "./lib/localStore.ts";
import { saveFile } from "./lib/platform.ts";

type Route = { name: "overview" } | { name: "handwriting" } | { name: "vault" } | { name: "doc"; id: string } | { name: "view"; token: string };
function parse(hash: string): Route {
  const d = hash.match(/^#\/d\/([0-9a-f-]{36})$/);
  if (d) return { name: "doc", id: d[1] };
  if (hash === "#/schreibprobe") return { name: "handwriting" };
  if (hash === "#/vault" || hash === "#/ideen" || hash.startsWith("#/vault?")) return { name: "vault" };
  const v = hash.match(/^#\/v\/([0-9a-f]{32})$/);
  if (v) return { name: "view", token: v[1] };
  return { name: "overview" };
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parse(location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(location.hash));
    window.addEventListener("hashchange", on);
    void initAccount();
    // Desktop: Doppelklick auf .nexusdraw öffnet die Datei als Zeichnung
    let stop: (() => void) | null = null;
    void listenDesktopFiles((d) => { location.hash = `#/d/${d.id}`; toast(`„${d.title}“ geöffnet`, "ok"); }, (e) => toastError(e)).then((u) => { stop = u; });
    return () => { window.removeEventListener("hashchange", on); stop?.(); };
  }, []);
  useEffect(() => {
    document.title = route.name === "overview" ? "Drawing Studio · JOPML Nexus" : route.name === "handwriting" ? "Schreibprobe · Drawing Studio" : route.name === "vault" ? "Ideen-Vault · Drawing Studio" : "Zeichnung · Drawing Studio";
  }, [route]);
  const go = (h: string) => { location.hash = h; };
  return (
    <ErrorBoundary>
      {route.name === "overview" ? <Overview open={(id) => go(`#/d/${id}`)} />
        : route.name === "handwriting" ? <Handwriting onBack={() => go("#/")} onOpenDoc={(id) => go(`#/d/${id}`)} />
        : route.name === "vault" ? <Vault onBack={() => go("#/")} onOpenDoc={(id) => go(`#/d/${id}`)} />
        : route.name === "doc" ? <Editor docId={route.id} onBack={() => go("#/")} />
        : <PublicView token={route.token} />}
      <Toaster />
    </ErrorBoundary>
  );
}

function PublicView({ token }: { token: string }) {
  const [doc, setDoc] = useState<DrawingDoc | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    publicDrawing(token).then((r) => {
      if (!r) { setErr("Dieser Link ist ungültig oder wurde deaktiviert."); return; }
      setDoc(newDoc({ id: r.id, title: r.title, content: sanitizeContent(r.content), role: "view", rev: 1, dirty: false, localOnly: true, updatedAt: r.updated_at }));
    }).catch((e) => setErr(e.message));
  }, [token]);
  if (err) return <div className="ds-empty ds-full">{err}</div>;
  if (!doc) return <div className="ds-boot">Zeichnung wird geladen …</div>;
  return <Editor readOnlyDoc={doc} onBack={() => { location.hash = "#/"; }} />;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error("Drawing Studio Fehler", error); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="ds-crash" role="alert">
        <h1>Da ist etwas schiefgelaufen.</h1>
        <p>Deine Zeichnungen sind sicher: sie liegen auf diesem Gerät gespeichert (letzter Stand vor dem Fehler).</p>
        <pre>{this.state.error.message}</pre>
        <div className="ds-row">
          <Button variant="primary" onClick={() => location.reload()}>Neu laden</Button>
          <Button onClick={() => { location.hash = "#/"; location.reload(); }}>Zur Übersicht</Button>
          <Button onClick={async () => {
            const all = await localStore.allDocs();
            await saveFile(`drawing-studio-sicherung-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(all.map(toNativeFile)), "application/json");
          }}>Alle Zeichnungen als Datei sichern</Button>
        </div>
      </div>
    );
  }
}
