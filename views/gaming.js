// #/gaming – deine Spiele und das KI-Netz: Solange ein Spiel läuft, nimmt dein PC keine KI-Aufgaben an
// (agent/gaming_guard.py liest ~/.ki-netz/games.txt, limits.json und die Pause-Datei).
import { rpc } from "../lib/api.js";
import { h, icon, toast, toastErr, formModal, empty, naNote, copyText, fmtAgo } from "../lib/ui.js";
import * as ext from "../lib/extensions.js";

export const DEFAULT_LIMITS = { gpu_busy_pct: 60, cpu_load_per_core: 0.85, unload_on_game: true };

/** Prozessname normalisieren wie gaming_guard.py (klein, ohne .exe). */
export const procName = (s) => String(s || "").trim().toLowerCase().replace(/\.exe$/, "");

/** Inhalt für ~/.ki-netz/games.txt aus der Spiele-Liste. */
export function gamesTxt(games = []) {
  const names = [...new Set(games.map((g) => procName(g.process)).filter((n) => /^[\w .-]{2,60}$/.test(n)))].sort();
  return `# Spiele für den KI-Netz-Gaming-Modus – ein Prozessname pro Zeile (aus Nexus › Gaming)\n${names.join("\n")}\n`;
}

export default async function gamingView() {
  const row = (await ext.get("plugin", "gaming").catch(() => null)) || { kind: "plugin", item_id: "gaming", permissions: ["kinetz.worker.own"], settings: {} };
  const s = { games: [], limits: { ...DEFAULT_LIMITS }, ...row.settings };
  const me = await rpc("nx_ai_me").catch(() => null);
  const workers = me?.workers || [];
  const box = h("div");

  const persist = async () => { try { await ext.save({ ...row, settings: s }); render(); } catch (e) { toastErr(e); } };
  const addGame = (g) => formModal(g ? "Spiel bearbeiten" : "Spiel hinzufügen", [
    { name: "name", label: "Name", value: g?.name || "", required: true, max: 60 },
    { name: "process", label: "Prozessname (Task-Manager › Details)", value: g?.process || "", required: true, max: 60, hint: "z. B. RobloxPlayerBeta.exe" },
    { name: "platform", label: "Plattform", type: "select", value: g?.platform || "pc", options: [["pc", "PC"], ["konsole", "Konsole"], ["handy", "Handy"]] },
  ], async (v) => {
    if (!/^[\w .-]{2,60}$/.test(procName(v.process))) throw new Error("Prozessname: nur Buchstaben, Zahlen, Punkt, Bindestrich, Leerzeichen");
    s.games = [...s.games.filter((x) => x !== g), { name: v.name, process: v.process, platform: v.platform }];
    await persist(); toast("Gespeichert");
  });

  const fileCard = (title, path, content) => h("div.card",
    h("h3", title), h("div.li-sub", path),
    h("pre", { style: { whiteSpace: "pre-wrap", maxHeight: "180px", overflow: "auto" } }, content),
    h("button.btn.sm", { onclick: () => copyText(content) }, icon("file"), "Kopieren"));

  function render() {
    const limitsJson = JSON.stringify(s.limits, null, 2);
    box.replaceChildren(
      h("div.card", h("h3", "Meine Spiele"),
        s.games.length ? h("div", s.games.map((g) => h("div.list-item", h("div.li-icon", icon("game")),
          h("div.li-main", h("div.li-title", g.name), h("div.li-sub", `${g.process} · ${g.platform}`)),
          h("button.btn.sm", { onclick: () => addGame(g) }, icon("edit")),
          h("button.btn.sm.ghost", { "aria-label": "Entfernen", onclick: () => { s.games = s.games.filter((x) => x !== g); persist(); } }, icon("trash")))))
          : empty("game", "Noch keine Spiele", "Bekannte Spiele (Roblox, Fortnite, CS2 …) erkennt der PC schon von selbst."),
        h("button.btn.sm.primary", { onclick: () => addGame(null) }, icon("plus"), "Spiel hinzufügen")),
      h("div.card", h("h3", "KI-Netz beim Spielen"),
        workers.length ? h("div", workers.map((w) => {
          const g = w.info?.gaming ?? w.gaming;
          return h("div.list-item", h("div.li-icon", icon("cpu")), h("div.li-main", h("div.li-title", w.name, " ",
            h("span.badge", { class: g ? "b-warn" : g === false ? "b-ok" : "b-idle" }, g ? "Pausiert – du spielst" : g === false ? "Bereit" : "Status unbekannt")),
          h("div.li-sub", [w.info?.paused_reason, w.last_seen ? `zuletzt ${fmtAgo(w.last_seen)}` : null].filter(Boolean).join(" · "))));
        })) : naNote("Noch kein eigener KI-Netz-Rechner. Unter KI › KI-Netz kannst du deinen PC verbinden."),
        h("p.muted", "Der PC pausiert automatisch, wenn ein Spiel läuft, die Grafikkarte stark belegt ist oder die Datei „pause“ im Ordner .ki-netz liegt. Geladene Modelle werden dann aus dem Grafikspeicher entfernt.")),
      fileCard("games.txt", "Windows: %USERPROFILE%\\.ki-netz\\games.txt · Linux/Mac: ~/.ki-netz/games.txt", gamesTxt(s.games)),
      fileCard("limits.json", "im selben Ordner", limitsJson),
      h("p.muted", "Fair spielen: Nexus hilft nicht bei Cheats, Bots oder dem Umgehen von Anti-Cheat."));
  }
  render();
  return h("div",
    h("div.page-head", h("div", h("h1", "Gaming"), h("p", "Spielen hat Vorrang: Dein PC teilt seine KI nur, wenn du nicht spielst."))),
    ext.live() ? null : naNote("Deine Spiele-Liste wird vorerst nur in diesem Browser gespeichert."),
    box);
}
