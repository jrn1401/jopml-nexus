// Automatische Modellwahl (Mindmap: „dass bei KI das Modell immer automatisch ausgesucht wird“) und
// Rechtshilfe im KI-Chat (Mindmap: „KI-Rechtshilfe einfach bei der KI mit rein“).
// Reine Funktionen ohne Netz – getestet in autopick.test.ts. Ausfall eines Anbieters fängt llm() wie bisher ab.

export type AutoPick = { id: string; reason: string; legal: boolean };

const LEGAL = /(\bgesetz|\brecht(?:s|lich)?\b|rechtsfrage|\bvertrag|\bvertr[äa]ge|§\s*\d|\bdsgvo\b|datenschutz|impressum|\bagb\b|widerruf|k[üu]ndig|jugendschutz|muttizettel|haftung|abmahn|urheber|gewerbe(?:anmeldung)?|steuer|kleinunternehmer|mietrecht|arbeitsrecht|bgb\b|stgb\b|juschg|gema\b|lizenz)/i;
const PLAN = /(plan|planung|kalkul|rechne|berechne|budget|kosten|break.?even|analys|vergleich|strategie|schritt.?f[üu]r.?schritt|ablauf|zeitplan|roadmap|warum|erkl[äa]r.*genau|debug|fehler|stack ?trace|exception|\bcode\b|sql|javascript|typescript|python|regex|algorithm|architektur)/i;
const WRITE = /(schreib|formulier|text f[üu]r|e-?mail|nachricht an|post f[üu]r|instagram|tiktok|caption|[üu]bersetz|zusammenfass|k[üu]rzer|umformulier|einladung|flyer|slogan|bewerbung|anschreiben)/i;

export function autoModel(text: string, opts: { historyLen?: number; json?: boolean } = {}): AutoPick {
  const t = String(text ?? "");
  const legal = LEGAL.test(t);
  const long = t.length > 1200 || (opts.historyLen ?? 0) > 6;
  if (PLAN.test(t) || long) return { id: "groq:openai/gpt-oss-120b", reason: long ? "lange Anfrage → gründliches Modell" : "Planen, Rechnen oder Code → gründliches Modell", legal };
  if (legal) return { id: "gemini:gemini-flash-latest", reason: "Rechtsfrage → ausgewogenes Modell mit gutem Deutsch", legal };
  if (WRITE.test(t)) return { id: "gemini:gemini-flash-latest", reason: "Texte schreiben → ausgewogenes Modell", legal };
  return { id: "gemini:gemini-flash-lite-latest", reason: "kurze Frage → schnellstes Modell", legal };
}

export const LEGAL_HINT = `

RECHTSFRAGE ERKANNT – so antwortest du:
- Erkläre verständlich die Rechtslage in Deutschland und nenne die einschlägigen Normen (z. B. § 312g BGB, Art. 6 DSGVO, § 5 DDG, JuSchG). Erfinde keine Paragrafen; bist du unsicher, sag es.
- Verweise auf die passenden Vorlagen in Nexus › Online & Teilen › Recht & Formulare (#/recht): Impressum, Datenschutz, Verträge, Muttizettel, Foto-Einwilligung, Gewerbe/Kleinunternehmer.
- Schließe mit einem kurzen Hinweis: „Keine Rechtsberatung – bei Streit, Fristen oder Geld lieber eine Anwältin/einen Anwalt oder die Verbraucherzentrale fragen.“`;
