// Anzeigen für Speicher- und Synchronisierungsstatus sowie das Konto.
import { useEffect, useState } from "react";
import { Cloud, CloudOff, RefreshCw, AlertTriangle, HardDrive, LogIn, User } from "lucide-react";
import { sync, type SyncState } from "../lib/sync.ts";
import { onAccount, type Account } from "../lib/account.ts";
import { fmtAgo } from "./ui.tsx";

export function useSync(): SyncState {
  const [s, setS] = useState(sync.state);
  useEffect(() => sync.onState(setS), []);
  return s;
}
export function useAccount(): Account {
  const [a, setA] = useState<Account>({ backend: null, label: "", mode: "local" });
  useEffect(() => onAccount(setA), []);
  return a;
}

export function SyncBadge({ local }: { local?: "saving" | "saved" | "dirty" | "error" }) {
  const s = useSync();
  const a = useAccount();
  let icon = <HardDrive size={14} />, text = "Auf diesem Gerät", kind = "idle", title = "Wird lokal gespeichert. Mit Nexus anmelden, um zwischen Geräten zu synchronisieren.";
  if (a.mode !== "local") {
    switch (s.status) {
      case "syncing": icon = <RefreshCw size={14} className="ds-spin" />; text = "Synchronisiert …"; kind = "busy"; title = "Abgleich mit Nexus läuft"; break;
      case "synced": icon = <Cloud size={14} />; text = "Gespeichert"; kind = "ok"; title = `In Nexus gespeichert ${fmtAgo(s.lastSync)}`; break;
      case "offline": icon = <CloudOff size={14} />; text = "Offline"; kind = "warn"; title = s.message ?? "Offline – lokal gespeichert"; break;
      case "notInstalled": icon = <AlertTriangle size={14} />; text = "Nur lokal"; kind = "warn"; title = s.message ?? ""; break;
      case "auth": icon = <AlertTriangle size={14} />; text = "Anmeldung abgelaufen"; kind = "bad"; title = s.message ?? ""; break;
      case "error": icon = <AlertTriangle size={14} />; text = "Sync-Fehler"; kind = "bad"; title = s.message ?? ""; break;
      default: icon = <Cloud size={14} />; text = "Verbunden"; kind = "ok";
    }
  }
  if (local === "saving") { text = a.mode === "local" ? "Speichert …" : text; }
  if (local === "error") { icon = <AlertTriangle size={14} />; text = "Speichern fehlgeschlagen"; kind = "bad"; title = "Der Gerätespeicher hat das Speichern abgelehnt (voll?)."; }
  return <span className={`ds-badge is-${kind}`} title={title} role="status" aria-live="polite">{icon}<span>{text}</span>{s.pending > 0 && a.mode !== "local" ? <em>{s.pending}</em> : null}</span>;
}

export function AccountChip({ onOpen }: { onOpen?: () => void }) {
  const a = useAccount();
  if (a.mode === "local") {
    return <a className="ds-chip-btn" href="../" title="In Nexus anmelden – danach synchronisiert Drawing Studio automatisch" onClick={(e) => { if (onOpen) { e.preventDefault(); onOpen(); } }}><LogIn size={14} /><span>Anmelden</span></a>;
  }
  return <button type="button" className="ds-chip-btn" onClick={onOpen} title={a.label}><User size={14} /><span className="ds-ellipsis">{a.label}</span></button>;
}
