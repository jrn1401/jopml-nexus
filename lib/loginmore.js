// Weitere Anmeldewege neben Google (Mindmap: „mehr Anmeldemöglichkeiten als Google“).
// 1) E-Mail-Link/Code: ohne Passwort, Supabase schickt einen Anmeldelink (und – wenn in der Vorlage {{ .Token }}
//    steht – einen 6-stelligen Code, praktisch für die installierte App). Funktioniert ohne weitere Einrichtung.
// 2) Weitere Anbieter (GitHub, Discord, Apple, Microsoft): erscheinen erst, wenn sie in Supabase eingerichtet und
//    in config.js unter loginProviders eingetragen sind – sonst gäbe es nur einen Fehler beim Klick.
import { sb } from "./api.js";
import { h, icon, toast } from "./ui.js";
import { CONFIG } from "../config.js";

export const PROVIDERS = { github: "GitHub", discord: "Discord", apple: "Apple", azure: "Microsoft", gitlab: "GitLab", twitch: "Twitch" };
const redirect = () => location.origin + location.pathname;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;

export function friendlyAuthError(msg = "") {
  if (/rate limit|too many|only request this after/i.test(msg)) return "Gerade wurden zu viele Anmelde-E-Mails verschickt. Bitte in ein paar Minuten erneut versuchen.";
  if (/signups not allowed|signup.*disabled/i.test(msg)) return "Neue Konten per E-Mail sind gerade nicht freigeschaltet – bitte mit Google anmelden.";
  if (/provider is not enabled|unsupported provider/i.test(msg)) return "Dieser Anmeldeweg ist noch nicht eingerichtet.";
  if (/expired|invalid.*(otp|token)/i.test(msg)) return "Der Code ist falsch oder abgelaufen. Fordere einen neuen an.";
  return msg || "Anmeldung fehlgeschlagen";
}

export function moreLogin({ onDone = () => location.reload() } = {}) {
  const mail = h("input.input", { type: "email", placeholder: "deine@email.de", autocomplete: "email", "aria-label": "E-Mail-Adresse", maxlength: 254 });
  const code = h("input.input.mono", { inputmode: "numeric", placeholder: "Code aus der E-Mail", autocomplete: "one-time-code", "aria-label": "Code", maxlength: 10 });
  const status = h("div.login-sub", { role: "status" });
  const codeRow = h("form.row.hidden", { style: { gap: "8px", marginTop: "8px" }, onsubmit: async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.verifyOtp({ email: mail.value.trim(), token: code.value.replace(/\D/g, ""), type: "email" });
    if (error) return toast(friendlyAuthError(error.message), "err", 7000);
    onDone();
  } }, code, h("button.btn", { type: "submit" }, "Bestätigen"));
  const send = h("button.btn.primary", { type: "submit" }, icon("send"), "Link schicken");
  const form = h("form.row", { style: { gap: "8px" }, onsubmit: async (e) => {
    e.preventDefault();
    const email = mail.value.trim();
    if (!EMAIL.test(email)) return toast("Bitte eine gültige E-Mail-Adresse eingeben", "err");
    send.disabled = true;
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect(), shouldCreateUser: true } });
    send.disabled = false;
    if (error) return toast(friendlyAuthError(error.message), "err", 7000);
    status.textContent = `E-Mail an ${email} ist unterwegs. Öffne den Link auf diesem Gerät – oder gib den Code hier ein. Auch im Spam-Ordner nachsehen.`;
    codeRow.classList.remove("hidden");
  } }, mail, send);
  const extra = (CONFIG.loginProviders || []).filter((p) => PROVIDERS[p]).map((p) => h("button.btn", { style: { width: "100%", justifyContent: "center", marginTop: "8px" }, onclick: async (e) => {
    e.currentTarget.disabled = true;
    const { error } = await sb.auth.signInWithOAuth({ provider: p, options: { redirectTo: redirect() } });
    if (error) { e.currentTarget.disabled = false; toast(friendlyAuthError(error.message), "err", 7000); }
  } }, `Mit ${PROVIDERS[p]} anmelden`));
  return h("details.login-more-ways", { style: { marginTop: "10px", textAlign: "left" } },
    h("summary", { style: { cursor: "pointer", fontSize: "13.5px" } }, "Ohne Google anmelden (E-Mail-Link", extra.length ? ", weitere" : "", ")"),
    h("div", { style: { marginTop: "8px" } }, form, codeRow, status, extra));
}
