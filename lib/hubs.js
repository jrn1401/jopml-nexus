// Module (Hubs): fassen die vielen Menüpunkte zu wenigen Bereichen zusammen.
// Seitenleiste bzw. Kopfleiste zeigt nur die Module; innerhalb eines Moduls wechselt man über Reiter.
// Alle alten Adressen (#/servers, #/hosting, …) bleiben gültig – sie landen einfach im passenden Modul.
import { h, icon } from "./ui.js";
import { local } from "./api.js";

// [Adresse, Reiter-Name, Symbol, Kurz-Erklärung]
// Admin (jrn): alles, was es gibt – nur 7 Module statt ~30 Menüpunkten.
export const ADMIN_HUBS = [
  { id: "start", label: "Start", icon: "dashboard", tabs: [["#/", "Dashboard", "dashboard", "Alles Wichtige auf einen Blick"], ["#/netz", "Netz-Überblick", "activity", "Websites, Server, PCs, Apps, Schlüssel – was läuft, was nicht"]] },
  { id: "planen", label: "Planen", icon: "check", hint: "Projekte, Schule, Aufgaben, Events und Dateien – alles, was du vorhast, an einem Ort.",
    tabs: [["#/projects", "Projekte", "folder", "Deine Projekte mit Modulen, Aufgaben und Dateien"], ["#/schule", "Schule", "book", "Fächer, Themen und Lernseiten"],
      ["#/tasks", "Aufgaben", "check", "Alle Aufgaben aus allen Projekten"], ["#/events", "Events", "calendar", "Events planen und rechnen"], ["#/pflichten", "Pflichten & Fristen", "check", "Was fürs Event zu erledigen ist – mit Fristen"],
      ["#/files", "Dateien", "file", "Alle hochgeladenen Dateien"], ["#/ideen", "Ideen", "sparkles", "Ideen aus deinen Zeichnungen mit Stand"]] },
  { id: "ki", label: "KI", icon: "sparkles", hint: "Alles rund um KI: Chat und Studio, das KI-Netz mit der Creator Suite, Zeichnen und Verbrauch.",
    tabs: [["#/studio", "KI-Studio", "sparkles", "Chat, Planen, Texte – Modell frei wählbar"], ["#/kinetz", "KI-Netz · Creator Suite", "cpu", "PCs teilen ihre KI, Creator Suite, Zugangsschlüssel"],
      ["#/ki-link", "KI verbinden", "bot", "Claude, ChatGPT oder Gemini mit deinem Konto verbinden"], ["draw/", "Drawing Studio", "draw", "Zeichnen, Mindmaps, Diagramme"],
      ["#/ai", "Verbrauch & Tokens", "activity", "Was die KI kostet und verbraucht"]] },
  { id: "online", label: "Online & Teilen", icon: "globe", hint: "Websites, Werbe-Links, Teilen mit anderen und Rechtliches.",
    tabs: [["#/web", "Websites", "globe", "Besucher, Erreichbarkeit und Deploys"], ["#/links", "Marketing-Links", "link", "Kurzlinks, QR-Codes und Klicks"],
      ["#/shares", "Teilen & Team", "users", "Live-Links und Freigaben"], ["#/recht", "Recht & Formulare", "book", "Impressum, Verträge, Formulare"], ["#/jopml", "JOPML", "layers", "Launcher-Programm und seine Nutzer"]] },
  { id: "geraete", label: "Geräte & Server", icon: "server", hint: "Alle Rechner an einem Ort: Server, dein Heim-PC und gehostete Apps.",
    tabs: [["#/servers", "Geräte & Server", "server", "Status, Auslastung, Befehle"], ["#/betrieb", "Heim-PC", "cpu", "Betrieb, Programme und Dienste auf dem PC"], ["#/hosting", "Hosting", "rocket", "Selbst gehostete Apps"]] },
  { id: "schluessel", label: "Schlüssel & Apps", icon: "key", hint: "API-Schlüssel (beliebig viele, auch mehrere pro Anbieter), eigene Apps und Sicherheit.",
    tabs: [["#/connections", "API-Schlüssel", "key", "Schlüssel einfügen – Dienst wird erkannt und verbunden"], ["#/apps", "Apps", "box", "Eigene Programme verbinden, steuern und überwachen"],
      ["#/security", "Sicherheit & Push", "lock", "Anmeldungen, Backups, Handy-Benachrichtigungen"]] },
  { id: "erweitern", label: "Erweitern", icon: "zap", hint: "Apps, Skills und Plugins, Automatisierungen und Gaming.",
    tabs: [["#/erweitern", "Apps · Skills · Plugins", "box", "Erweiterungen mit klaren Rechten aktivieren, Skills finden"], ["#/automationen", "Automatisierungen", "zap", "Erinnerungen und Aufgaben nach Zeitplan"],
      ["#/gaming", "Gaming", "game", "Spiele-Liste, KI-Netz pausiert beim Spielen"]] },
  { id: "verwaltung", label: "Verwaltung", icon: "users", hint: "Nur für Admins: Nutzer, Protokolle, Fehler und Systemprüfung.",
    tabs: [["#/users", "Benutzer & Rollen", "users", "Nutzer, Rollen, Freischaltungen"], ["#/tarife", "Tarife & Limits", "layers", "Grenzen pro Nutzer, Flutschutz, höhere Tarife vergeben"], ["#/activity", "Aktivitäten", "activity", "Wer hat was geändert"],
      ["#/errors", "Fehlerzentrale", "alert", "Fehler aller Nutzer – mit KI-Hilfe"], ["#/system", "Systemprüfung", "check", "Läuft alles?"], ["#/help", "Handbuch", "book", "Anleitung für alles"]] },
];

// Normale Nutzer: dieselben wichtigen Funktionen, eigene Daten (nur Admin-Dinge fehlen).
export const USER_HUBS = [
  { id: "start", label: "Start", icon: "dashboard", tabs: [["#/", "Übersicht", "dashboard", "Deine Projekte und was ansteht"], ["#/netz", "Netz-Überblick", "activity", "Deine Websites, PCs, Apps und Schlüssel – was läuft, was nicht"]] },
  { id: "planen", label: "Planen", icon: "check", hint: "Aufgaben und Events planen – mit KI-Hilfe.",
    tabs: [["#/aufgaben", "Aufgaben", "check", "Alles, was zu tun ist"], ["#/events", "Events", "calendar", "Events planen, rechnen, Tickets"], ["#/pflichten", "Pflichten & Fristen", "check", "Was fürs Event zu erledigen ist – mit Fristen"]] },
  { id: "ki", label: "KI", icon: "sparkles", hint: "KI-Studio, das KI-Netz (PCs teilen ihre KI) und das Drawing Studio.",
    tabs: [["#/studio", "KI-Studio", "sparkles", "Chat, Planen, Texte – Modell frei wählbar"], ["#/kinetz", "KI-Netz · Creator Suite", "cpu", "Beitreten, Zugangsschlüssel einlösen, eigene PCs"],
      ["#/ki-link", "KI verbinden", "bot", "Claude, ChatGPT oder Gemini mit deinem Konto verbinden"], ["draw/", "Drawing Studio", "draw", "Zeichnen, Mindmaps, Diagramme"]] },
  { id: "online", label: "Online & Teilen", icon: "globe", hint: "Deine Websites, Geteiltes und Rechtliches.",
    tabs: [["#/websites", "Websites", "globe", "Besucher, Erreichbarkeit und Deploys"], ["#/geteilt", "Geteilt", "users", "Mit dir geteilt und von dir geteilt"], ["#/recht", "Recht & Formulare", "book", "Impressum, Verträge, Formulare"]] },
  { id: "schluessel", label: "Schlüssel & Apps", icon: "key", hint: "Beliebig viele API-Schlüssel (auch mehrere pro Anbieter) und eigene Apps.",
    tabs: [["#/verbindungen", "API-Schlüssel", "key", "Schlüssel einfügen – Dienst wird erkannt und verbunden"], ["#/apps", "Apps", "box", "Eigene Programme verbinden, steuern und überwachen"]] },
  { id: "erweitern", label: "Erweitern", icon: "zap", hint: "Apps, Skills und Plugins, Automatisierungen und Gaming.",
    tabs: [["#/erweitern", "Apps · Skills · Plugins", "box", "Erweiterungen mit klaren Rechten aktivieren, Skills finden"], ["#/automationen", "Automatisierungen", "zap", "Erinnerungen und Aufgaben nach Zeitplan"],
      ["#/gaming", "Gaming", "game", "Spiele-Liste, KI-Netz pausiert beim Spielen"]] },
  { id: "hilfe", label: "Hilfe", icon: "info", tabs: [["#/hilfe", "Hilfe", "info", "Anleitungen und KI-Hilfe"]] },
];

const pathOf = (hash) => (hash || "#/").split("?")[0].replace(/^#\/?/, "");
const tabPath = (href) => href.replace(/^#\/?/, "");

/** Zu welchem Modul (und Reiter) gehört die aktuelle Adresse? */
export function hubFor(hubs, hash = location.hash) {
  const cur = pathOf(hash);
  let best = null, bestLen = -1;
  for (const hub of hubs) for (const t of hub.tabs) {
    if (!t[0].startsWith("#")) continue;
    const p = tabPath(t[0]);
    const hit = p === "" ? cur === "" : cur === p || cur.startsWith(p + "/");
    if (hit && p.length > bestLen) { best = { hub, tab: t }; bestLen = p.length; }
  }
  return best;
}

/** Nur Reiter zeigen, deren Seite es gibt (ok(href) entscheidet). */
export function visibleHubs(hubs, ok) {
  return hubs.map((hub) => ({ ...hub, tabs: hub.tabs.filter(([href]) => !href.startsWith("#") || ok(href)) })).filter((hub) => hub.tabs.length);
}

/** Ziel beim Klick auf ein Modul: zuletzt benutzter Reiter, sonst der erste. */
export function hubTarget(hub, scope) {
  const last = local.get(`hub:${scope}:${hub.id}`, null);
  return hub.tabs.find(([href]) => href === last)?.[0] || hub.tabs[0][0];
}
export function rememberTab(hubs, scope) {
  const m = hubFor(hubs);
  if (m && m.hub.tabs.length > 1) local.set(`hub:${scope}:${m.hub.id}`, m.tab[0]);
}

/** Reiterleiste oben im Inhalt (nur, wenn das Modul mehrere Reiter hat). */
export function hubBar(hubs) {
  const m = hubFor(hubs);
  if (!m || m.hub.tabs.length < 2) return null;
  const { hub, tab } = m;
  return h("div.hub-bar",
    h("div.hub-title", icon(hub.icon), h("b", hub.label), hub.hint ? h("span.faint", hub.hint) : null),
    h("nav.hub-tabs", { "aria-label": hub.label },
      hub.tabs.map(([href, label, ic, desc]) => h("a", { href, title: desc || label, class: href === tab[0] ? "on" : "", "aria-current": href === tab[0] ? "page" : null }, icon(ic), h("span", label)))));
}
