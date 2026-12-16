// Übergaben (gemeinsames Arbeitsprotokoll): Ist Claude, Gemini oder ChatGPT am Limit, steht hier der Stand
// (Aufgabe, erledigt, nächster Schritt, Dateien, Branch). Jede andere KI – auch die Creator-Suite-KI im KI-Netz –
// macht genau dort weiter. Daten nur über nx_ai_handoff_save und die eigenen Zeilen in nx_ai_handoffs (RLS).
import { sb, q, rpc } from "../lib/api.js";
import { h, icon, fmtAgo, empty, toast, toastErr, modal, formModal, copyText } from "../lib/ui.js";
import { kinetzGen } from "../lib/kinetz-ai.js";

const STATUS = { offen: ["Offen", "b-pri"], "übernommen": ["Übernommen", "b-ok"], erledigt: ["Erledigt", "b-idle"] };
const reload = () => window.dispatchEvent(new Event("hashchange"));
const card = (headKids, ...body) => h("div.card", h("div.card-head", ...headKids), h("div.card-body", ...body));

// null = Migration nx_ai_handoff.sql fehlt noch
export async function loadHandoffs() {
  try {
    return await q(sb.from("nx_ai_handoffs").select("*").neq("status", "erledigt").order("created_at", { ascending: false }).limit(20));
  } catch (e) {
    if (/does not exist|Could not find|schema cache/.test(String(e.message || e))) return null;
    throw e;
  }
}

// Weiter-Prompt: gleicher Aufbau wie nexus_agent.py handoff take
export function handoffPrompt(x) {
  const l = [`Übernimm diese Aufgabe aus dem Nexus-Arbeitsprotokoll (Übergabe ${x.id}).`, `Projekt: ${x.project}`, `Aufgabe: ${x.task}`];
  if (x.repo) l.push(`Repository: ${x.repo}${x.branch ? `, Branch ${x.branch}` : ""}`);
  if (x.done) l.push(`Bisher erledigt: ${x.done}`);
  if (x.next) l.push(`Nächster Schritt: ${x.next}`);
  if (x.files?.length) l.push(`Betroffene Dateien: ${x.files.join(", ")}`);
  l.push("Lies zuerst den Stand im Repository, mach beim nächsten Schritt weiter und trag am Ende den neuen Stand als Übergabe ein (nexus_agent.py handoff put --id … oder handoff done …).");
  return l.join("\n");
}

const save = (p, id, from = "mensch") => rpc("nx_ai_handoff_save", { p, p_id: id || null, p_from: from });

function editForm(x) {
  formModal(x ? "Übergabe fortschreiben" : "Neue Übergabe", [
    { name: "project", label: "Projekt", value: x?.project, required: true, half: true, max: 120 },
    { name: "branch", label: "Branch", value: x?.branch, half: true, placeholder: "claude/…" },
    { name: "task", label: "Aufgabe", type: "textarea", rows: 2, value: x?.task, required: true, max: 2000 },
    { name: "done", label: "Bisher erledigt", type: "textarea", rows: 3, value: x?.done, max: 8000 },
    { name: "next", label: "Nächster Schritt", type: "textarea", rows: 2, value: x?.next, max: 4000 },
    { name: "files", label: "Dateien (mit Komma getrennt)", value: (x?.files || []).join(", "), max: 4000 },
    { name: "repo", label: "Repository (besitzer/name)", value: x?.repo, half: true, placeholder: "jrn1401/creator-suite" },
    { name: "reason", label: "Grund", value: x?.reason, half: true, placeholder: "z. B. Claude-Limit" },
  ], async (v) => {
    if (!v.project || !v.task) throw new Error("Projekt und Aufgabe fehlen");
    const p = { ...v, files: v.files.split(",").map((f) => f.trim()).filter(Boolean) };
    if (x) { delete p.project; delete p.task; delete p.repo; }
    await save(p, x?.id);
    toast("Übergabe gespeichert"); reload();
  }, { wide: true });
}

// Creator-Suite-KI im KI-Netz macht weiter: Antwort (Plan/Code-Vorschlag) zum Übernehmen anzeigen
async function continueInKinetz(x, btn) {
  btn.disabled = true;
  try {
    await save({ status: "übernommen" }, x.id, "creator-suite");
    const r = await kinetzGen({
      system: "Du bist die KI der Creator Suite im KI-Netz. Eine andere KI ist am Limit. Mach genau beim nächsten Schritt weiter: "
        + "kurz der Plan, dann konkreter Code oder konkrete Schritte. Erfinde keine Dateiinhalte, die du nicht kennst – sag, was du dafür lesen musst.",
      prompt: handoffPrompt(x),
    });
    const text = r.text.trim() || "(keine Antwort)";
    modal(`Weiter im KI-Netz · ${r.model.replace("kinetz:", "")}`, h("div.stack",
      h("pre.code", { style: { whiteSpace: "pre-wrap", maxHeight: "55vh", overflow: "auto", margin: 0 } }, text)),
    { wide: true, foot: [
      h("button.btn", { onclick: () => copyText(text) }, "Kopieren"),
      h("button.btn.primary", { onclick: async () => {
        await save({ done: `${x.done ? x.done + "\n" : ""}KI-Netz (${r.model.replace("kinetz:", "")}): ${text.slice(0, 1500)}` }, x.id, "creator-suite").catch(toastErr);
        toast("Ins Arbeitsprotokoll übernommen"); reload();
      } }, "Ins Protokoll übernehmen"),
    ] });
  } catch (e) { toastErr(e); }
  finally { btn.disabled = false; }
}

export function handoffCard(list) {
  const head = [h("h3", icon("activity"), "Übergaben · Arbeitsprotokoll"), h("button.btn.sm", { onclick: () => editForm(null) }, icon("plus"), "Neue Übergabe")];
  const intro = h("p.faint", { style: { margin: "0 0 10px" } },
    "Ist Claude, Gemini oder ChatGPT am Limit, steht hier der Stand. Jede andere KI macht genau dort weiter: Weiter-Prompt kopieren, "
    + "oder die Creator-Suite-KI im KI-Netz weitermachen lassen. Claude Code: python3 tools/ki-netz/nexus_agent.py handoff put|list|take|done.");
  if (!list.length) return card(head, intro, empty("check", "Keine offenen Übergaben", "Neue Übergaben erscheinen hier automatisch."));
  return card(head, intro, h("div.stack", { style: { gap: "10px" } }, ...list.map((x) => {
    const [label, cls] = STATUS[x.status] || [x.status, "b-idle"];
    const go = h("button.btn.sm.primary", { onclick: () => continueInKinetz(x, go) }, "Im KI-Netz weitermachen");
    return h("div.card", { style: { padding: "12px" } },
      h("div.row", { style: { gap: "8px", flexWrap: "wrap", alignItems: "center" } },
        h("span.badge", { class: cls }, label), h("b", x.project), h("span", x.task),
        h("span.faint", { style: { marginLeft: "auto" } }, `${x.from_agent}${x.taken_by ? ` → ${x.taken_by}` : ""} · ${fmtAgo(x.updated_at)}`)),
      x.next ? h("div", { style: { marginTop: "6px" } }, h("span.faint", "Nächster Schritt: "), x.next) : null,
      x.files?.length ? h("div.faint", { style: { marginTop: "4px", fontSize: "12px" } }, x.files.join(" · ")) : null,
      h("div.row", { style: { gap: "6px", marginTop: "8px", flexWrap: "wrap" } },
        h("button.btn.sm", { onclick: () => copyText(handoffPrompt(x)) }, "Weiter-Prompt kopieren"), go,
        h("button.btn.sm", { onclick: () => editForm(x) }, "Fortschreiben"),
        h("button.btn.ghost.sm", { onclick: () => save({ status: "erledigt" }, x.id).then(() => { toast("Erledigt"); reload(); }, toastErr) }, "Erledigt")));
  })));
}
