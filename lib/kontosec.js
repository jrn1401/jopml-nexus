// Konto-Sicherheit für alle Nutzer: Zwei-Faktor-Anmeldung (Authenticator-App, Supabase MFA/TOTP),
// eigene Anmeldungen ansehen, auf anderen Geräten bzw. überall abmelden.
import { sb, rpc } from "./api.js";
import { h, icon, toast, toastErr, modal, confirmDialog, fmtAgo } from "./ui.js";

const mfa = () => sb.auth.mfa;
const CODE_RE = /^\d{6}$/;

/** Braucht diese Sitzung noch den zweiten Faktor? (Nutzer hat 2FA, Sitzung ist erst Stufe 1) */
export async function needsSecondFactor() {
  try {
    const { data, error } = await mfa().getAuthenticatorAssuranceLevel();
    if (error || !data) return false;
    return data.nextLevel === "aal2" && data.currentLevel !== "aal2";
  } catch { return false; }
}

async function verifiedFactors() {
  const { data, error } = await mfa().listFactors();
  if (error) throw error;
  return (data?.totp || []).filter((f) => f.status === "verified");
}

/** Ganze Seite: Code aus der Authenticator-App eingeben, bevor Nexus lädt. */
export function secondFactorGate(root, { appName = "Nexus", onDone } = {}) {
  const inp = h("input.input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, placeholder: "123456", "aria-label": "Sechsstelliger Code",
    style: { fontSize: "22px", letterSpacing: "6px", textAlign: "center", fontFamily: "monospace" } });
  const msg = h("div.faint", { style: { minHeight: "18px", fontSize: "13px" } });
  const btn = h("button.btn.primary", { onclick: go }, "Bestätigen");
  async function go() {
    const code = inp.value.replace(/\s/g, "");
    if (!CODE_RE.test(code)) { msg.textContent = "Bitte die 6 Ziffern aus der App eingeben."; return; }
    btn.disabled = true; msg.textContent = "Prüfe …";
    try {
      const [f] = await verifiedFactors();
      if (!f) { onDone?.(); return; }
      const { error } = await mfa().challengeAndVerify({ factorId: f.id, code });
      if (error) throw error;
      onDone?.();
    } catch (e) { btn.disabled = false; msg.textContent = /invalid|expired/i.test(e?.message || "") ? "Code falsch oder abgelaufen – bitte den aktuellen Code nehmen." : (e?.message || "Fehler"); inp.select(); }
  }
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  inp.addEventListener("input", () => { if (CODE_RE.test(inp.value.trim())) go(); });
  root.replaceChildren(h("div.guest-wrap", { style: { display: "grid", placeItems: "center", minHeight: "100vh", padding: "24px" } },
    h("section.card", { style: { maxWidth: "380px", width: "100%" } }, h("div.card-body.stack",
      h("h2.row", { style: { margin: 0 } }, icon("lock"), " Zweiter Schritt"),
      h("p", { style: { margin: 0, fontSize: "14px" } }, `Dein ${appName}-Konto ist mit Zwei-Faktor-Anmeldung geschützt. Gib den Code aus deiner Authenticator-App ein.`),
      inp, btn, msg,
      h("button.linklike", { style: { fontSize: "13px" }, onclick: async () => { await sb.auth.signOut({ scope: "local" }); location.hash = ""; location.reload(); } }, "Abmelden")))));
  setTimeout(() => inp.focus(), 30);
}

function enrollDialog(done) {
  let factorId = null, finished = false;
  const box = h("div.stack", h("div.spinner"));
  const m = modal("Zwei-Faktor-Anmeldung einrichten", box, { onClose: () => { if (factorId && !finished) mfa().unenroll({ factorId }).catch(() => {}); } });
  (async () => {
    try {
      // Reste abgebrochener Versuche aufräumen (sonst „Name schon vergeben“)
      const { data: all } = await mfa().listFactors();
      for (const f of (all?.all || []).filter((x) => x.status !== "verified")) await mfa().unenroll({ factorId: f.id }).catch(() => {});
      const { data, error } = await mfa().enroll({ factorType: "totp", friendlyName: `Authenticator ${new Date().toLocaleDateString("de-DE")}` });
      if (error) throw error;
      factorId = data.id;
      const qr = data.totp?.qr_code || "";
      const img = h("img", { alt: "QR-Code für die Authenticator-App", style: { width: "200px", height: "200px", background: "#fff", borderRadius: "8px", padding: "8px", alignSelf: "center" },
        src: qr.startsWith("data:") ? qr : `data:image/svg+xml;utf-8,${encodeURIComponent(qr)}` });
      const code = h("input.input", { inputmode: "numeric", autocomplete: "one-time-code", maxlength: 6, placeholder: "6-stelliger Code", "aria-label": "Code aus der App", style: { fontFamily: "monospace", letterSpacing: "4px" } });
      const ok = h("button.btn.primary", { onclick: async () => {
        const c = code.value.replace(/\s/g, "");
        if (!CODE_RE.test(c)) return toast("Bitte die 6 Ziffern aus der App eingeben", "err");
        ok.disabled = true;
        try { const { error: e } = await mfa().challengeAndVerify({ factorId, code: c }); if (e) throw e; finished = true; m.close(); toast("Zwei-Faktor-Anmeldung ist aktiv"); done?.(); }
        catch (e) { ok.disabled = false; toastErr(e); }
      } }, "Aktivieren");
      box.replaceChildren(
        h("ol", { style: { margin: 0, paddingLeft: "20px", fontSize: "13.5px", lineHeight: 1.6 } },
          h("li", "Authenticator-App öffnen (z. B. Google Authenticator, Microsoft Authenticator, 2FAS, Aegis, Bitwarden)."),
          h("li", "QR-Code scannen – oder den Schlüssel unten von Hand eintragen."),
          h("li", "Den 6-stelligen Code aus der App hier eingeben.")),
        img,
        h("div.faint", { style: { fontSize: "12px", wordBreak: "break-all", textAlign: "center" } }, "Schlüssel: ", h("code", data.totp?.secret || "")),
        h("div.row", code, ok),
        h("div.na-note", icon("info"), h("div", "Ab jetzt fragt Nexus nach der Anmeldung zusätzlich nach dem Code. Geht das Handy verloren, hilft der Admin beim Zurücksetzen.")));
      setTimeout(() => code.focus(), 30);
    } catch (e) {
      box.replaceChildren(h("div.banner.bad", icon("alert"), h("div", /mfa|factor|disabled|not enabled/i.test(e?.message || "")
        ? "Zwei-Faktor ist auf dem Server noch nicht freigeschaltet. Bitte den Admin fragen." : (e?.message || "Fehler"))));
    }
  })();
}

/** Karte „Sicherheit“ für Einstellungen (Nutzer) und Sicherheitsseite (Admin). */
export function securityCard() {
  const body = h("div.card-body.stack", h("div.spinner"));
  const card = h("section.card", h("div.card-head", h("h3.row", icon("lock"), "Konto-Sicherheit")), body);
  async function draw() {
    let factors = [], logins = [], uinfo = null;
    const [f, l, u] = await Promise.allSettled([verifiedFactors(), rpc("nx_my_logins"), sb.auth.getUser()]);
    if (f.status === "fulfilled") factors = f.value;
    if (l.status === "fulfilled") logins = l.value || [];
    if (u.status === "fulfilled") uinfo = u.value?.data?.user || null;
    const providers = [...new Set((uinfo?.identities || []).map((i) => i.provider))].map((p) => ({ google: "Google", email: "E-Mail", github: "GitHub", discord: "Discord", anonymous: "Gast" }[p] || p));
    const on = factors.length > 0;
    const newDev = logins.filter((x) => x.new_device && Date.now() - new Date(x.ts).getTime() < 7 * 864e5).length;
    body.replaceChildren(
      h("div.list",
        h("div.list-item", h("span.dot", { class: on ? "ok" : "warn" }),
          h("div.li-main", h("div.li-title", "Zwei-Faktor-Anmeldung"), h("div.li-sub", on ? `Aktiv · ${factors[0].friendly_name || "Authenticator-App"}` : "Aus – mit einer Authenticator-App ist dein Konto viel sicherer")),
          on ? h("button.btn.sm", { onclick: async () => {
            if (!(await confirmDialog("Zwei-Faktor ausschalten?", "Danach reicht wieder die normale Anmeldung.", { ok: "Ausschalten" }))) return;
            try { for (const x of factors) { const { error } = await mfa().unenroll({ factorId: x.id }); if (error) throw error; } await sb.auth.refreshSession().catch(() => {}); toast("Zwei-Faktor ausgeschaltet"); draw(); } catch (e) { toastErr(e); }
          } }, "Ausschalten") : h("button.btn.sm.primary", { onclick: () => enrollDialog(draw) }, icon("lock"), "Einrichten")),
        h("div.list-item", h("span.dot", { class: "ok" }), h("div.li-main", h("div.li-title", "Anmeldewege"), h("div.li-sub", providers.length ? providers.join(", ") : "–"))),
        h("div.list-item", h("div.li-main", h("div.li-title", "Auf anderen Geräten abmelden"), h("div.li-sub", "Dieses Gerät bleibt angemeldet – alle anderen müssen sich neu anmelden")),
          h("button.btn.sm", { onclick: async () => {
            if (!(await confirmDialog("Andere Geräte abmelden?", "Alle anderen Browser und Handys werden abgemeldet.", { ok: "Abmelden" }))) return;
            const { error } = await sb.auth.signOut({ scope: "others" }); error ? toastErr(error) : toast("Andere Geräte abgemeldet");
          } }, icon("logout"), "Andere abmelden")),
        h("div.list-item", h("div.li-main", h("div.li-title", "Überall abmelden"), h("div.li-sub", "Auch dieses Gerät – z. B. wenn du ein Gerät verloren hast")),
          h("button.btn.sm.danger", { onclick: async () => {
            if (!(await confirmDialog("Überall abmelden?", "Du wirst auf allen Geräten abgemeldet, auch hier.", { ok: "Überall abmelden" }))) return;
            await sb.auth.signOut({ scope: "global" }); location.hash = ""; location.reload();
          } }, "Überall abmelden"))),
      newDev ? h("div.banner.warn", icon("alert"), h("div", `${newDev} Anmeldung${newDev === 1 ? "" : "en"} von einem neuen Gerät in den letzten 7 Tagen. Warst du das nicht? „Überall abmelden“ und Zwei-Faktor einschalten.`)) : null,
      h("div", h("div.faint", { style: { fontSize: "12.5px", margin: "4px 0" } }, "Letzte Anmeldungen"),
        logins.length ? h("div.list", logins.slice(0, 8).map((x) => h("div.list-item",
          h("div.li-main", h("div.li-title", x.device || "Unbekanntes Gerät", x.new_device ? h("span.badge.b-warn", { style: { marginLeft: "6px" } }, "neues Gerät") : null),
            h("div.li-sub", [fmtAgo(x.ts), x.ip].filter(Boolean).join(" · "))))))
          : h("div.faint", { style: { fontSize: "13px" } }, l.status === "rejected" ? "Noch nicht verfügbar." : "Noch keine Anmeldungen gespeichert.")));
  }
  draw();
  return card;
}
