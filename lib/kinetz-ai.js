// KI-Studio ↔ KI-Netz: Anfragen an die eigenen PCs/den Oracle-Server statt an Cloud-KI.
// Wird genutzt, wenn als Modell „KI-Netz · …“ gewählt ist, oder automatisch, wenn die Cloud-KI am Tageslimit ist.
// Nur über nx_ai_submit/nx_ai_cancel und die eigene Zeile in nx_ai_jobs (RLS).
import { sb, rpc } from "./api.js";

export const KINETZ_PREFIX = "kinetz:";
let cache = null;

// Erreichbare KI-Netz-Modelle für mich (leer = kein Mitglied oder kein PC online). 60 s zwischengespeichert.
export async function kinetzModels() {
  if (cache && Date.now() - cache.at < 60000) return cache.list;
  let list = [];
  try { list = await rpc("nx_ai_models"); } catch { list = []; }
  cache = { at: Date.now(), list: Array.isArray(list) ? list : [] };
  return cache.list;
}

const pickModel = (list) => {
  // größtes Modell zuerst (Zahl vor „b“ im Namen), Dauer-Knoten bevorzugt bei Gleichstand
  const size = (m) => Number((m.model.match(/(\d+(?:\.\d+)?)b/) || [])[1] || 0);
  return [...list].sort((a, b) => size(b) - size(a) || Number(b.always_on) - Number(a.always_on))[0]?.model || null;
};

// Eine Anfrage ans KI-Netz; wartet höchstens timeoutMs auf das Ergebnis
export async function kinetzGen({ system, prompt, model, timeoutMs = 180000 }) {
  const m = model || pickModel(await kinetzModels());
  if (!m) throw new Error("Im KI-Netz ist gerade kein Rechner online.");
  const messages = [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: String(prompt).slice(0, 60000) }];
  const id = await rpc("nx_ai_submit", { p_kind: "chat", p_model: m, p_input: { messages } });
  const job = await new Promise((resolve) => {
    let done = false;
    const end = (j) => { if (done) return; done = true; clearInterval(t); clearTimeout(to); resolve(j); };
    const poll = async () => {
      const { data } = await sb.from("nx_ai_jobs").select("id,status,result,error").eq("id", id).maybeSingle();
      if (data && ["done", "failed", "cancelled"].includes(data.status)) end(data);
    };
    const t = setInterval(poll, 2500); poll();
    const to = setTimeout(() => { rpc("nx_ai_cancel", { p_job: id }).catch(() => {}); end({ status: "failed", error: "Zeitüberschreitung im KI-Netz" }); }, timeoutMs);
  });
  if (job.status !== "done" || !job.result) throw new Error(job.error || "KI-Netz: keine Antwort");
  return { text: String(job.result.text || ""), model: `${KINETZ_PREFIX}${m}` };
}

// Ist die Cloud-KI am Limit (oder nicht erreichbar)? Dann darf das KI-Netz übernehmen.
export const isLimitError = (e) => /Tageslimit|Limit erreicht|limit|quota|429|zu viele|überlastet|nicht erreichbar/i.test(String(e?.message || e));
