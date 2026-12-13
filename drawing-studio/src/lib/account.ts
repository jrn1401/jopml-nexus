// Wer ist angemeldet, und über welchen Weg wird synchronisiert?
// Reihenfolge: gespeicherter Zugangsschlüssel (Desktop) → Nexus-Sitzung (Web/iPad) → nur lokal.
import { SessionBackend, TokenBackend, supabase, type Backend, CloudError } from "./cloud.ts";
import { localStore } from "./localStore.ts";
import { sync } from "./sync.ts";
import { isDesktop } from "./platform.ts";

export interface Account { backend: Backend | null; label: string; mode: "local" | "session" | "token"; error?: string; }

const TOKEN_KEY = "access-token";
let current: Account = { backend: null, label: "Nur auf diesem Gerät", mode: "local" };
const listeners = new Set<(a: Account) => void>();
export const account = () => current;
export function onAccount(fn: (a: Account) => void) { listeners.add(fn); fn(current); return () => { listeners.delete(fn); }; }
function setAccount(a: Account) { current = a; listeners.forEach((l) => l(a)); sync.setBackend(a.backend); }

export async function initAccount(): Promise<Account> {
  const token = await localStore.get<string | null>(TOKEN_KEY, null);
  if (token) {
    const ok = await connectToken(token, false);
    if (ok) return current;
  }
  if (!isDesktop()) {
    try {
      const { data } = await supabase().auth.getSession();
      if (data.session) {
        const b = new SessionBackend();
        const who = await b.who();
        setAccount({ backend: b, label: who?.label ?? "Nexus", mode: "session" });
        supabase().auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") setAccount({ backend: null, label: "Nur auf diesem Gerät", mode: "local" }); });
        return current;
      }
    } catch { /* offline: Sitzung kann trotzdem lokal liegen */ }
  }
  setAccount({ backend: null, label: "Nur auf diesem Gerät", mode: "local" });
  return current;
}

/** Zugangsschlüssel prüfen und speichern. Offline wird er trotzdem übernommen (Prüfung beim nächsten Abgleich). */
export async function connectToken(token: string, persist = true): Promise<boolean> {
  const t = token.trim();
  if (!/^nxd_[0-9a-f]{48}$/.test(t)) throw new Error("Das ist kein gültiger Drawing-Studio-Schlüssel (nxd_…).");
  const b = new TokenBackend(t);
  try {
    const who = await b.who();
    if (persist) await localStore.set(TOKEN_KEY, t);
    setAccount({ backend: b, label: who.label, mode: "token" });
    return true;
  } catch (e) {
    if (e instanceof CloudError && e.code === "offline") {
      if (persist) await localStore.set(TOKEN_KEY, t);
      setAccount({ backend: b, label: "Schlüssel (offline)", mode: "token" });
      return true;
    }
    if (!persist) { setAccount({ backend: null, label: "Nur auf diesem Gerät", mode: "local", error: e instanceof Error ? e.message : String(e) }); return false; }
    throw e;
  }
}

export async function signOut() {
  await localStore.set(TOKEN_KEY, null);
  if (current.mode === "session") await supabase().auth.signOut({ scope: "local" });
  setAccount({ backend: null, label: "Nur auf diesem Gerät", mode: "local" });
}
