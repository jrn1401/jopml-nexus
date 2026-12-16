// Ideen aus jrns Zeichnungen im Drawing Studio (große Mindmap „Projektidee“, Fire-Tablet-Skizze, Homelab, Claude-Display).
// Pflege: Claude trägt hier den Stand ein, sobald eine Idee umgesetzt oder entschieden ist.
// status: fertig | teilweise | arbeit | geplant | du (du musst etwas tun) | entscheidung (du musst entscheiden)
// quelle: Name der Zeichnung; zitat: jrns Notiz sinngemäß; wo: Link in Nexus oder auf GitHub; was: Stand in einem Satz.

export const STAND = "2026-12-16";

export const STATUS = {
  fertig: ["Fertig", "b-ok"],
  teilweise: ["Teilweise", "b-acc"],
  arbeit: ["In Arbeit", "b-pri"],
  geplant: ["Geplant", "b-idle"],
  du: ["Du bist dran", "b-warn"],
  entscheidung: ["Entscheidung nötig", "b-warn"],
};

const GH = "https://github.com/jrn1401/jopml-nexus/pull/";

export const IDEAS = [
  { gruppe: "Nexus als Herzstück", items: [
    { t: "Nexus als Haupt-Tool für alle Projekte", zitat: "Nexus ist mein Herzstück, von dem aus ich alle Projekte steuern und einsehen will", status: "fertig",
      was: "Dashboard, Projekte, Apps, Geräte, Events und Websites laufen in Nexus zusammen.", wo: "#/" },
    { t: "Websites verwalten", zitat: "website verwalten", status: "fertig", was: "Websites mit Statusseiten und Hosting.", wo: "#/web" },
    { t: "Apps verwalten", zitat: "apps verwalten", status: "fertig", was: "App-Zentrale mit Verbindungsschlüsseln, Logs und Befehlen.", wo: "#/apps" },
    { t: "Schule und Projekte drin", zitat: "schule und projekte drinne", status: "fertig", was: "Schule (Lernatlas) und Projekte haben eigene Bereiche.", wo: "#/schule" },
    { t: "Projekte und Schule gemeinsam sortieren", zitat: "Projekte und Schule sind ja quasi eins, kann besser sortieren", status: "arbeit",
      was: "Projekte-Liste zeigt Schulthemen mit an, mit Umschalter Alle / Projekte / Schule (Entwurf PR #24).", wo: GH + "24" },
    { t: "Ideen und Funktionen im Überblick", zitat: "Ideen und Funktionen zusammenfassen – Idee im Überblick", status: "fertig",
      was: "Diese Seite: jede Idee aus deinen Zeichnungen mit Stand." },
    { t: "Ideen-Vault wie Obsidian/Graphify", zitat: "Drawing Studio als Ideen-Vault, Ideen eingeben, alles verknüpft", status: "arbeit", quelle: "Nachricht 15.12.",
      was: "Ideen eintippen, automatisch einsortieren, Graph, Export als Obsidian-Markdown + graph.json (Entwurf PR #30). KIs legen Ideen über den KI-Link ab (PR #28).", wo: GH + "30" },
    { t: "Projekte, Schule und Dateien mit Unterordnern", zitat: "Projekte/Schule/Dateien vereinfachen mit Unterordnern", status: "teilweise", quelle: "Nachricht 15.12.",
      was: "Modul „Planen“ bündelt Projekte, Schule, Aufgaben, Events und Dateien (PR #27, live). Schulthemen in der Projektliste: Entwurf PR #24.", wo: GH + "24" },
  ] },
  { gruppe: "Ein KI-Assistent für alles", items: [
    { t: "Ein KI-Chat, der alles kann (auch Recht)", zitat: "quasi ein KI-Chat mit Recht und so, der super funktioniert – z. B. KI-Rechtshilfe einfach bei der KI mit rein", status: "arbeit",
      was: "Der KI-Chat erkennt Rechtsfragen, nennt Normen (keine erfundenen) und zeigt einen Knopf zu Recht & Formulare (Entwurf PR #33).", wo: GH + "33" },
    { t: "Modell wird automatisch ausgesucht", zitat: "dass bei KI das Modell immer automatisch ausgesucht wird", status: "fertig",
      was: "„Auto“ ist voreingestellt. Neu: Auto wählt nach Inhalt – großes Modell zum Planen, Gemini zum Schreiben und für Recht, schnelles Modell sonst (PR #33).", wo: GH + "33" },
    { t: "Assistent mit lokalem KI-Netz und eigenen API-Schlüsseln", zitat: "der KI-Assistent soll mit dem lokalen KI-Netzwerk funktionieren und den API-Keys", status: "teilweise",
      was: "Eigene Schlüssel kann man einfügen. Das KI-Netz als Anbieter baut gerade der Creator-Suite-Thread ein.", wo: "#/kinetz" },
    { t: "Alle möglichen APIs verwalten", zitat: "alle möglichen API verwalten", status: "teilweise",
      was: "API-Schlüssel, Verbindungen und KI-Verbrauch sind da. Fremde Dienste (z. B. Stripe, Mail) fehlen noch.", wo: "#/connections" },
    { t: "Claude, ChatGPT und Gemini an einem Ort", zitat: "Kommunikationsassistent zwischen verschiedenen KIs … Chat, Claude, Gemini an einem Ort nutzen", status: "arbeit",
      was: "Persönlicher KI-Link: ChatGPT, Claude und Gemini arbeiten im selben Konto (Entwurf PR #28). Agenten-Notizen verbinden Claude und Claude Code.", wo: GH + "28" },
    { t: "KIs per Schlüssel mit Nexus verbinden", zitat: "Schlüssel, die man bei sich in ChatGPT, Claude oder Gemini einträgt, und die KI kann dann das Programm nutzen", status: "arbeit",
      was: "KI-Link pro Nutzer als Remote-MCP über HTTPS: ChatGPT, Claude, Gemini tragen Aufgaben, Events, Projekte und Ideen ein und lesen Websites (Entwurf PR #28). Für Apps: PR #23.", wo: GH + "28" },
    { t: "Claude Code nutzen für mehr Bandbreite", zitat: "claude code nutzen – mehr Bandbreite und Nutzen – mehr KI und Nutzbarkeit", status: "fertig",
      was: "Claude Code arbeitet mit Agenten-Schlüssel und Notizkanal direkt an Nexus und Creator Suite.", wo: "#/kinetz" },
  ] },
  { gruppe: "KI-Netz, Creator Suite und Homelab", items: [
    { t: "KI-Netz: Anfragen über Supabase an PCs und Oracle", zitat: "alles über Supabase und Oracle sicher, mein PC nur zur Bearbeitung der Anfragen", status: "fertig",
      was: "Supabase vermittelt, Rechner holen Aufgaben nur ab. Oracle-VM fehlt noch.", wo: "#/kinetz", quelle: "Homelab" },
    { t: "Zugangsschlüssel, einmal gültig, an Google-Konto gebunden", zitat: "einloggen mit Google und einem Zugangsschlüssel, den ich als Admin generiere", status: "fertig",
      was: "nxz_-Schlüssel in der KI-Netz-Übersicht.", wo: "#/kinetz", quelle: "Homelab" },
    { t: "KI-Studio läuft mit der Creator Suite", zitat: "KI-Studio könnte ja mit der Creator Suite funktionieren", status: "fertig",
      was: "KI-Netz und Creator Suite sind ein Modul mit Übersicht, Studio und Anmeldung (PR #21).", wo: "#/kinetz" },
    { t: "Homecloud und lokale Dienste per Zugangsschlüssel", zitat: "Home-Cloud, die lokal auf dem Netzwerk ist, einfach verbinden, und mit einem Zugangsschlüssel hat man Zugriff", status: "teilweise",
      was: "Homelab-Kit und App-Zentrale können das; Vaultwarden/Immich laufen noch nicht.", wo: "#/apps" },
    { t: "Setup „Ich will ins Netzwerk“", zitat: "beim Programm sagen ich will ins Netzwerk, dann wird ein Setup installiert und dein PC ist Teil des Netzwerks", status: "teilweise",
      was: "Installer für Windows und Linux gibt es (tools/ki-netz). Ein Knopf in Nexus fehlt noch.", wo: "#/kinetz" },
    { t: "Netzwerke und Websites im Überblick", zitat: "Netzwerke im Überblick, WBS im Überblick haben", status: "arbeit",
      was: "Neue Seite Netz-Überblick für alle: Websites, PCs, Apps, KI-Netz-Rechner, Schlüssel und KI-Links mit Gesamtzustand in % (Entwurf PR #34).", wo: GH + "34" },
    { t: "Ohne Nutzungslimits dank Community", zitat: "schnell und einfach … ohne Nutzungslimits, sondern mithilfe von Community", status: "entscheidung",
      was: "Technisch möglich (fremde PCs als Rechenknoten). Offen: Wer darf rechnen, wer haftet, was sehen Knoten?", wo: "#/kinetz" },
  ] },
  { gruppe: "Für alle öffnen", items: [
    { t: "Alle Funktionen auch für Freunde und andere Nutzer", zitat: "alle Funktionen, die ich habe, sollen auch Freunde und andere Nutzer haben können", status: "teilweise",
      was: "Eigener Arbeitsbereich mit denselben Modulen (PR #27, live), Gäste-Links, Einladungen. Für alle in Arbeit: KI-Link (#28), KI-Netz (#32), Netz-Überblick (#34), Zwei-Faktor (#35).", wo: GH + "27" },
    { t: "Account, AGB und alles rechtlich Wichtige", zitat: "öffentlich zugänglich mit einem Account, AGBs und allem, was rechtlich wichtig ist", status: "fertig",
      was: "Impressum, Datenschutz, AGB, Nutzungsbedingungen, KI-Hinweise sind online. Vor dem großen Start rechtlich prüfen lassen.", wo: "#/agb" },
    { t: "Google-Anmeldung für mehr als 100 Nutzer", zitat: "dass ich bei Google endlich aus dem Testkontingent rauskomme", status: "fertig",
      was: "Die Google-App ist in Produktion (16.12.), damit können sich mehr als 100 Nutzer anmelden.", wo: "https://console.cloud.google.com/auth/audience" },
    { t: "Mehr Anmeldewege als Google", zitat: "mehr Anmeldemöglichkeiten als Google", status: "arbeit",
      was: "E-Mail-Link ohne Passwort gebaut, weitere Anbieter (GitHub, Discord, Apple, Microsoft) per Einstellung zuschaltbar (Entwurf PR #31).", wo: GH + "31" },
    { t: "Admin stellt ein und begrenzt", zitat: "ich mehr als Admin einstellen kann und begrenzen kann", status: "arbeit",
      was: "Tarife mit Grenzen pro Nutzer (Aufgaben, Events, Websites, Zeichnungen, KI pro Tag), vergeben per E-Mail, auch befristet (Entwurf PR #29).", wo: GH + "29" },
    { t: "Schutz gegen Fluten und DDoS", zitat: "dass man nichts DDoSen kann, nicht fluten kann, und es Schutz für alles gibt", status: "arbeit",
      was: "Neu: Flutschutz (max. neue Einträge pro Minute und Konto, PR #29), KI-Link mit 120 Aufrufen/min (PR #28). Dazu API-Rate-Limit, KI-Tageslimits, RLS. Offen: Leaked-Password-Schutz.", wo: GH + "29" },
    { t: "Menüs für Admin und Nutzer zusammenlegen", zitat: "Menüpunkte zusammenführen, alle Funktionen für alle", status: "fertig", quelle: "Nachricht 15.12.",
      was: "Wenige Module mit Reitern, gleiche Funktionen für alle; Admin behält nur Nutzer, Rollen, Schlüssel, Limits (PR #27, live).", wo: GH + "27" },
    { t: "Mehr Sicherheitsfunktionen", zitat: "mehr Sicherheitsfunktionen", status: "arbeit",
      was: "Für alle: Zwei-Faktor mit Authenticator-App, eigene Anmeldungen mit Warnung bei neuem Gerät, andere Geräte/überall abmelden (Entwurf PR #35).", wo: GH + "35" },
  ] },
  { gruppe: "Geld verdienen", items: [
    { t: "Abo-Modelle und aufsteigen", zitat: "Abo-Modelle, Zugang zum Netzwerk, zu allem aufsteigen, andere Funktionen mit Abos", status: "teilweise",
      was: "Grundlage steht: Tarife Basis/Unterstützer/Pro (PR #29), ein Abo setzt später nur den Tarif. Bezahlung zurückgestellt (15.12.): braucht Zahlungsanbieter, Gewerbe, Widerrufsbelehrung.", wo: GH + "29" },
    { t: "Spenden", zitat: "Spenden und so was", status: "arbeit", was: "Entschieden: zuerst Spenden. Knopf „Nexus unterstützen“ ist gebaut (Entwurf PR #25), fehlt nur dein Link.", wo: GH + "25" },
    { t: "Abos selbst einstellen", zitat: "dass Abos so was auch einstellen", status: "arbeit", was: "Admin-Seite #/tarife: Tarife anlegen, Grenzen und Preis-Hinweis festlegen (Entwurf PR #29).", wo: GH + "29" },
  ] },
  { gruppe: "Geräte", items: [
    { t: "Altes Fire-Tablet als Nachttisch-Anzeige", zitat: "altes Fire-Tablet, Akku kaputt, nur diese Ansichten: Wecker, Claude, Nexus, Streaming, eigener KI-Assistent ohne Mikrofon", status: "arbeit",
      was: "Seite tablet.html mit Daueranzeige und 4 Ansichten zum Wischen, Anleitung TABLET.md (Entwurf PR #22). Vorschau: tablet.html#demo", wo: GH + "22", quelle: "Unbenannte Zeichnung" },
    { t: "Claude-Status-Display", zitat: "ausgewähltes Projekt, Status, Hinweise, laufende Prozesse, Kontingent, Fortschritt", status: "teilweise",
      was: "Firmware, Gehäuse und Web-Anzeige fertig (PR #12, noch offen). Hardware bei dir.", wo: GH + "12", quelle: "claude bildschirm interface" },
  ] },
];
