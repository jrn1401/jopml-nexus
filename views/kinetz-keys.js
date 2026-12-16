// KI-Schlüssel gemeinsam mit der Creator Suite: Eine Quelle für Gemini, Groq, OpenAI & Co. Die Creator-Suite-Engine
// (Server auf dem PC, nie der Browser) holt sich die eigenen KI-Schlüssel mit einem Verbindungsschlüssel nxs_… ab und gibt
// dort eingetragene zurück. Klartext der KI-Schlüssel kommt nie in diesen Browser; der Verbindungsschlüssel nur einmal.
import { rpc } from "../lib/api.js";
import { h, icon, fmtAgo, toast, toastErr, modal, copyText } from "../lib/ui.js";

const reload = () => window.dispatchEvent(new Event("hashchange"));
const card = (headKids, ...body) => h("div.card", h("div.card-head", ...headKids), h("div.card-body", ...body));

// null = Migration nx_ai_keys_share.sql fehlt noch
export async function loadKeyLink() {
  try { return await rpc("nx_ai_keylink_status"); }
  catch (e) { if (/does not exist|Could not find|schema cache/.test(String(e.message || e))) return null; throw e; }
}

function showOnce(r) {
  const code = h("code", { style: { wordBreak: "break-all", userSelect: "all" } }, r.key);
  modal("Verbindungsschlüssel für die Creator Suite", h("div.stack", { style: { gap: "10px" } },
    h("div.banner.warn", "Wird nur jetzt angezeigt. In der Creator Suite unter Einstellungen › KI-Schlüssel aus Nexus einfügen – nicht in Chats oder ins Repo."),
    code,
    h("div.row", h("button.btn.primary", { onclick: () => copyText(r.key) }, icon("copy"), "Kopieren")),
    h("p.faint", { style: { margin: 0 } }, `Gültig bis ${new Date(r.expires_at).toLocaleDateString("de-DE")}. Neu erzeugen macht den alten sofort ungültig.`)));
}

export function keyShareCard(st) {
  const create = h("button.btn.sm" + (st.active ? "" : ".primary"), { onclick: async () => {
    create.disabled = true;
    try { showOnce(await rpc("nx_ai_keylink_create", { p_label: "Creator Suite" })); reload(); }
    catch (e) { toastErr(e); create.disabled = false; }
  } }, icon("key"), st.active ? "Neu erzeugen" : "Verbinden");
  const revoke = st.active ? h("button.btn.ghost.sm", { onclick: async () => {
    try { await rpc("nx_ai_keylink_revoke"); toast("Verbindung getrennt"); reload(); } catch (e) { toastErr(e); }
  } }, "Trennen") : null;
  return card([h("h3", icon("key"), "KI-Schlüssel mit der Creator Suite teilen"), h("div.row", { style: { gap: "6px" } }, create, revoke)],
    h("p.muted", { style: { margin: 0 } }, "Deine KI-Schlüssel (Gemini, Groq, OpenAI, Anthropic, NVIDIA …) gelten in Nexus und in der Creator Suite – in beide Richtungen. Andere Schlüssel (Netlify, Eventfrog …) bleiben in Nexus. Mehrere Schlüssel pro Anbieter werden abwechselnd genutzt."),
    st.active
      ? h("div.row", { style: { gap: "10px", flexWrap: "wrap", marginTop: "8px" } },
          h("span.badge.b-ok", `Verbunden ${st.hint}`),
          h("span.faint", st.last_used_at ? `zuletzt abgeglichen ${fmtAgo(st.last_used_at)}` : "noch nicht abgeglichen"),
          h("span.faint", `gültig bis ${new Date(st.expires_at).toLocaleDateString("de-DE")}`))
      : h("p.faint", { style: { margin: "8px 0 0" } }, "Noch nicht verbunden."));
}
