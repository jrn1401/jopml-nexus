// Persönliche Einstellungen (pro Gerät).
import { useEffect, useState } from "react";

export interface Prefs {
  /** "auto": Excalidraw erkennt den Stift; "pen": nur Stift zeichnet, Finger verschiebt; "touch": Finger zeichnet auch */
  penMode: "auto" | "pen" | "touch";
  canvasTheme: "light" | "dark";
  background: string;
  grid: boolean;
  snap: boolean;
  onboardingDone: boolean;
  defaultRoughness: 0 | 1 | 2;
  defaultFont: number;
}
const KEY = "ds:prefs";
const DEFAULTS: Prefs = { penMode: "auto", canvasTheme: "dark", background: "#ffffff", grid: false, snap: true, onboardingDone: false, defaultRoughness: 0, defaultFont: 6 };

let cur: Prefs = load();
const ls = new Set<(p: Prefs) => void>();
function load(): Prefs {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { ...DEFAULTS }; }
}
export const prefs = () => cur;
export function setPrefs(p: Partial<Prefs>) {
  cur = { ...cur, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch { /* privat */ }
  ls.forEach((l) => l(cur));
}
export function usePrefs(): Prefs {
  const [p, setP] = useState(cur);
  useEffect(() => { ls.add(setP); return () => { ls.delete(setP); }; }, []);
  return p;
}
