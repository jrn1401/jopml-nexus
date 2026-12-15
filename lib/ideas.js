// Ideen aus jrns Zeichnungen im Drawing Studio (große Mindmap „Projektidee“, Fire-Tablet-Skizze, Homelab, Claude-Display).
// Pflege: Claude trägt hier den Stand ein, sobald eine Idee umgesetzt oder entschieden ist.
// status: fertig | teilweise | arbeit | geplant | du (du musst etwas tun) | entscheidung (du musst entscheiden)
// quelle: Name der Zeichnung; zitat: jrns Notiz sinngemäß; wo: Link in Nexus oder auf GitHub; was: Stand in einem Satz.

export const STAND = "2026-12-15";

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
  ] },
  { gruppe: "Ein KI-Assistent für alles", items: [
    { t: "Ein KI-Chat, der alles kann (auch Recht)", zitat: "quasi ein KI-Chat mit Recht und so, der super funktioniert – z. B. KI-Rechtshilfe einfach bei der KI mit rein", status: "teilweise",
      was: "KI-Assistent (unten rechts) und Recht & Formulare gibt es schon. Rechtsfragen landen noch nicht automatisch in der Rechts-Sammlung.", wo: "#/recht" },
    { t: "Modell wird automatisch ausgesucht", zitat: "dass bei KI das Modell immer automatisch ausgesucht wird", status: "fertig",
      was: "Im KI-Assistenten ist „Auto“ voreingestellt.", wo: "#/ai" },
    { t: "Assistent mit lokalem KI-Netz und eigenen API-Schlüsseln", zitat: "der KI-Assistent soll mit dem lokalen KI-Netzwerk funktionieren und den API-Keys", status: "teilweise",
      was: "Eigene Schlüssel kann man einfügen. Das KI-Netz als Anbieter baut gerade der Creator-Suite-Thread ein.", wo: "#/kinetz" },
    { t: "Alle möglichen APIs verwalten", zitat: "alle möglichen API verwalten", status: "teilweise",
      was: "API-Schlüssel, Verbindungen und KI-Verbrauch sind da. Fremde Dienste (z. B. Stripe, Mail) fehlen noch.", wo: "#/connections" },
    { t: "Claude, ChatGPT und Gemini an einem Ort", zitat: "Kommunikationsassistent zwischen verschiedenen KIs … Chat, Claude, Gemini an einem Ort nutzen", status: "teilweise",
      was: "Agenten-Notizen verbinden Claude und Claude Code. Gemini und Groq laufen im Assistenten.", wo: "#/kinetz" },
    { t: "KIs per Schlüssel mit Nexus verbinden", zitat: "Schlüssel, die man bei sich in ChatGPT, Claude oder Gemini einträgt, und die KI kann dann das Programm nutzen", status: "arbeit",
      was: "MCP-Server für Claude Desktop, Claude Code und Gemini CLI mit dem Agenten-Schlüssel nxg_ (Entwurf PR #23). ChatGPT braucht noch einen Server über HTTPS.", wo: GH + "23" },
    { t: "Claude Code nutzen für mehr Bandbreite", zitat: "claude code nutzen – mehr Bandbreite und Nutzen – mehr KI und Nutzbarkeit", status: "fertig",
      was: "Claude Code arbeitet mit Agenten-Schlüssel und Notizkanal direkt an Nexus und Creator Suite.", wo: "#/kinetz" },
  ] },
  { gruppe: "KI-Netz, Creator Suite und Homelab", items: [
    { t: "KI-Netz: Anfragen über Supabase an PCs und Oracle", zitat: "alles über Supabase und Oracle sicher, mein PC nur zur Bearbeitung der Anfragen", status: "fertig",
      was: "Supabase vermittelt, Rechner holen Aufgaben nur ab. Oracle-VM fehlt noch.", wo: "#/kinetz", quelle: "Homelab" },
    { t: "Zugangsschlüssel, einmal gültig, an Google-Konto gebunden", zitat: "einloggen mit Google und einem Zugangsschlüssel, den ich als Admin generiere", status: "fertig",
      was: "nxz_-Schlüssel in der KI-Netz-Übersicht.", wo: "#/kinetz", quelle: "Homelab" },
    { t: "KI-Studio läuft mit der Creator Suite", zitat: "KI-Studio könnte ja mit der Creator Suite funktionieren", status: "arbeit",
      was: "Studio läuft unter Nexus; Zusammenführung mit dem KI-Netz macht der Thread „Creator Suite über Nexus und KI-Netz betreiben“.", wo: "studio/" },
    { t: "Homecloud und lokale Dienste per Zugangsschlüssel", zitat: "Home-Cloud, die lokal auf dem Netzwerk ist, einfach verbinden, und mit einem Zugangsschlüssel hat man Zugriff", status: "teilweise",
      was: "Homelab-Kit und App-Zentrale können das; Vaultwarden/Immich laufen noch nicht.", wo: "#/apps" },
    { t: "Setup „Ich will ins Netzwerk“", zitat: "beim Programm sagen ich will ins Netzwerk, dann wird ein Setup installiert und dein PC ist Teil des Netzwerks", status: "teilweise",
      was: "Installer für Windows und Linux gibt es (tools/ki-netz). Ein Knopf in Nexus fehlt noch.", wo: "#/kinetz" },
    { t: "Netzwerke und Websites im Überblick", zitat: "Netzwerke im Überblick, WBS im Überblick haben", status: "teilweise",
      was: "Geräte & Server und KI-Netz zeigen Rechner; eine gemeinsame Netzwerk-Karte fehlt.", wo: "#/servers" },
    { t: "Ohne Nutzungslimits dank Community", zitat: "schnell und einfach … ohne Nutzungslimits, sondern mithilfe von Community", status: "entscheidung",
      was: "Technisch möglich (fremde PCs als Rechenknoten). Offen: Wer darf rechnen, wer haftet, was sehen Knoten?", wo: "#/kinetz" },
  ] },
  { gruppe: "Für alle öffnen", items: [
    { t: "Alle Funktionen auch für Freunde und andere Nutzer", zitat: "alle Funktionen, die ich habe, sollen auch Freunde und andere Nutzer haben können", status: "teilweise",
      was: "Nutzer bekommen einen eigenen Arbeitsbereich, Gäste-Links und Einladungen. Viele Admin-Bereiche sind noch nur für dich.", wo: "#/users" },
    { t: "Account, AGB und alles rechtlich Wichtige", zitat: "öffentlich zugänglich mit einem Account, AGBs und allem, was rechtlich wichtig ist", status: "fertig",
      was: "Impressum, Datenschutz, AGB, Nutzungsbedingungen, KI-Hinweise sind online. Vor dem großen Start rechtlich prüfen lassen.", wo: "#/agb" },
    { t: "Google-Anmeldung für mehr als 100 Nutzer", zitat: "dass ich bei Google endlich aus dem Testkontingent rauskomme", status: "du",
      was: "Google Cloud Console › Google Auth Platform › Zielgruppe › „App veröffentlichen“. Für E-Mail/Profil reicht das ohne Prüfung; Name/Logo braucht Markenbestätigung.", wo: "https://console.cloud.google.com/auth/audience" },
    { t: "Mehr Anmeldewege als Google", zitat: "mehr Anmeldemöglichkeiten als Google", status: "entscheidung",
      was: "Supabase kann E-Mail-Link, Apple, Microsoft, GitHub, Discord. Du wählst, ich baue die Knöpfe.", wo: "#/users" },
    { t: "Admin stellt ein und begrenzt", zitat: "ich mehr als Admin einstellen kann und begrenzen kann", status: "teilweise",
      was: "Rollen, Sperren und KI-Tageslimit pro Mitglied gibt es. Tarife mit Grenzen fehlen.", wo: "#/kinetz" },
    { t: "Schutz gegen Fluten und DDoS", zitat: "dass man nichts DDoSen kann, nicht fluten kann, und es Schutz für alles gibt", status: "teilweise",
      was: "API-Rate-Limit, KI-Tageslimits, RLS auf allen Tabellen. Offen: Leaked-Password-Schutz, pg_net verschieben.", wo: "#/security" },
  ] },
  { gruppe: "Geld verdienen", items: [
    { t: "Abo-Modelle und aufsteigen", zitat: "Abo-Modelle, Zugang zum Netzwerk, zu allem aufsteigen, andere Funktionen mit Abos", status: "geplant",
      was: "Zurückgestellt (15.12.): erst Spenden. Braucht später Zahlungsanbieter, Gewerbe und Widerrufsbelehrung." },
    { t: "Spenden", zitat: "Spenden und so was", status: "arbeit", was: "Entschieden: zuerst Spenden. Knopf „Nexus unterstützen“ ist gebaut (Entwurf PR #25), fehlt nur dein Link.", wo: GH + "25" },
    { t: "Abos selbst einstellen", zitat: "dass Abos so was auch einstellen", status: "geplant", was: "Admin-Seite für Tarife und Grenzen, sobald das Bezahlmodell steht." },
  ] },
  { gruppe: "Geräte", items: [
    { t: "Altes Fire-Tablet als Nachttisch-Anzeige", zitat: "altes Fire-Tablet, Akku kaputt, nur diese Ansichten: Wecker, Claude, Nexus, Streaming, eigener KI-Assistent ohne Mikrofon", status: "arbeit",
      was: "Seite tablet.html mit Daueranzeige und 4 Ansichten zum Wischen, Anleitung TABLET.md (Entwurf PR #22). Vorschau: tablet.html#demo", wo: GH + "22", quelle: "Unbenannte Zeichnung" },
    { t: "Claude-Status-Display", zitat: "ausgewähltes Projekt, Status, Hinweise, laufende Prozesse, Kontingent, Fortschritt", status: "teilweise",
      was: "Firmware, Gehäuse und Web-Anzeige fertig (PR #12, noch offen). Hardware bei dir.", wo: GH + "12", quelle: "claude bildschirm interface" },
  ] },
];
