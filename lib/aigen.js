// KI-Erzeugung für Werkzeuge: nutzt die neue Route „gen“ (Modellwahl, Ton, Gedächtnis);
// solange sie noch nicht freigeschaltet ist, automatisch über den normalen KI-Chat.
import { nx, aiModel } from "./api.js";
import { KINETZ_PREFIX, kinetzGen, kinetzModels, isLimitError } from "./kinetz-ai.js";

let genMissing = false;
export function parseJson(t) {
  if (!t) return null;
  try { return JSON.parse(t); } catch { /* weiter */ }
  const m = String(t).match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* weiter */ } }
  return null;
}

// { task, instructions, input, json, withContext } → { text, json, model }
export async function aiGen(opts = {}) {
  const { instructions, input, json = false } = opts;
  const viaNet = async (model) => {
    const system = `${instructions}${json ? "\n\nAntworte NUR mit dem geforderten JSON (kein Markdown drumherum)." : ""}`;
    const r = await kinetzGen({ system, prompt: input, model });
    return { text: r.text, json: json ? parseJson(r.text) : null, model: r.model, remaining: null };
  };
  // Modell „KI-Netz · …“ gewählt: direkt an die eigenen PCs
  const chosen = aiModel();
  if (typeof chosen === "string" && chosen.startsWith(KINETZ_PREFIX)) return viaNet(chosen.slice(KINETZ_PREFIX.length) || null);
  try { return await cloudGen(opts); }
  catch (e) {
    // Cloud-KI am Limit: das KI-Netz übernimmt, wenn ich Mitglied bin und ein Rechner online ist
    if (isLimitError(e) && (await kinetzModels()).length) return viaNet(null);
    throw e;
  }
}

async function cloudGen({ task = "", instructions, input, json = false, withContext = false, projectId, maxTokens = 2000 } = {}) {
  if (!genMissing) {
    try {
      const r = await nx("gen", { task, instructions, input, json, with_context: withContext, project_id: projectId, max_tokens: maxTokens });
      return { text: r.text, json: r.json ?? (json ? parseJson(r.text) : null), model: r.model, remaining: r.remaining };
    } catch (e) {
      if (!/Unbekannter Endpunkt/.test(String(e?.message))) throw e;
      genMissing = true;
    }
  }
  const q = `${instructions}\n\n${json ? "Antworte im Feld answer NUR mit dem geforderten JSON (kein Markdown drumherum).\n\n" : ""}EINGABE:\n${input}`.slice(0, 2900);
  const r = await nx("ai", { history: [], question: q });
  const text = String(r.answer || "");
  return { text, json: json ? parseJson(text) : null, model: r.model, remaining: r.remaining };
}
