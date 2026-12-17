// Automatisierungen: Beschreibung und Vorprüfung im Browser. Die verbindliche Prüfung macht die Datenbank
// (nx_automation_problem in supabase/migrations/nx_extensions.sql) – diese Regeln müssen dazu passen.
export const WEEKDAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const ACTIONS = { notify: "Benachrichtigung an mich", task: "Aufgabe für mich anlegen" };

export function describeTrigger(t = {}) {
  if (t.type === "manual") return "nur von Hand";
  if (t.type === "interval") return `alle ${t.minutes} Minuten`;
  if (t.type === "daily") return `täglich um ${t.at || "08:00"} Uhr`;
  if (t.type === "weekly") return `jeden ${WEEKDAYS[(Number(t.weekday) || 1) - 1]} um ${t.at || "08:00"} Uhr`;
  return "unbekannt";
}

/** Gleiche Regeln wie nx_automation_problem – gibt Fehlertext oder null zurück. */
export function problem(trigger, actions) {
  const t = trigger?.type;
  if (!["manual", "interval", "daily", "weekly"].includes(t)) return "Unbekannter Auslöser";
  if (t === "interval" && !(Number.isInteger(Number(trigger.minutes)) && String(trigger.minutes).length)) return "Intervall in Minuten fehlt";
  if (t === "interval" && Number(trigger.minutes) < 15) return "Kürzester Takt sind 15 Minuten";
  if ((t === "daily" || t === "weekly") && !/^([01]\d|2[0-3]):[0-5]\d$/.test(trigger.at || "08:00")) return "Uhrzeit ungültig (HH:MM)";
  if (t === "weekly" && !/^[1-7]$/.test(String(trigger.weekday ?? ""))) return "Wochentag 1–7 fehlt";
  if (!Array.isArray(actions) || actions.length < 1 || actions.length > 5) return "1 bis 5 Aktionen nötig";
  for (const a of actions) {
    if (!ACTIONS[a.type]) return "Nur Benachrichtigung oder Aufgabe erlaubt";
    if (!a.title || a.title.length > 120) return "Jede Aktion braucht einen Titel (max. 120 Zeichen)";
    if ((a.body || "").length > 1000) return "Text zu lang (max. 1000 Zeichen)";
    if ("due_in_days" in a && !/^\d{1,3}$/.test(String(a.due_in_days))) return "Fälligkeit in Tagen ungültig";
  }
  return null;
}

/** Aus Formularwerten (eine Aktion) ein Automatisierungs-Objekt bauen. */
export function fromForm(v) {
  const trigger = { type: v.type };
  if (v.type === "interval") trigger.minutes = Number(v.minutes);
  if (v.type === "daily" || v.type === "weekly") trigger.at = v.at || "08:00";
  if (v.type === "weekly") trigger.weekday = Number(v.weekday);
  const action = { type: v.action, title: v.title };
  if (v.body) action.body = v.body;
  if (v.action === "task" && v.due !== "" && v.due !== undefined) action.due_in_days = Number(v.due);
  return { name: v.name, trigger, actions: [action] };
}

export const TEMPLATES = [
  { name: "Wochenplan am Montag", trigger: { type: "weekly", weekday: 1, at: "07:30" }, actions: [{ type: "task", title: "Woche planen", due_in_days: 0 }] },
  { name: "Lernen täglich", trigger: { type: "daily", at: "16:00" }, actions: [{ type: "notify", title: "Zeit zum Lernen", body: "30 Minuten für die nächste Klausur." }] },
  { name: "Backup prüfen (Homelab)", trigger: { type: "weekly", weekday: 7, at: "18:00" }, actions: [{ type: "task", title: "Homelab-Backup prüfen", due_in_days: 1 }] },
  { name: "Event-Fristen ansehen", trigger: { type: "weekly", weekday: 3, at: "18:00" }, actions: [{ type: "notify", title: "Event-Pflichten & Fristen ansehen", body: "#/pflichten" }] },
];
