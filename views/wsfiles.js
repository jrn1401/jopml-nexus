// #/dateien im Nutzerbereich: privater Dateispeicher für jedes Konto.
// Dateien liegen im Bucket cc-files unter u/<eigene-id>/… – Speicher-Regeln und RLS (nx_files) lassen nur den Besitzer heran.
import { sb, q, categoryFor, MAX_UPLOAD, isSecretFile } from "../lib/api.js";
import { h, icon, fmtBytes, fmtAgo, fmtNum, empty, confirmDialog, toast, toastErr, debounce } from "../lib/ui.js";

const BUCKET = "cc-files";
const CATS = ["code", "doku", "konfiguration", "daten", "design", "medien", "paket", "sonstiges"];
const safeName = (n) => String(n).normalize("NFC").replace(/[\\/]+/g, "_").normalize("NFKD").replace(/[^A-Za-z0-9._\-()]+/g, "_").slice(-150) || "datei";

/** Alle eigenen Dateien aus dem Speicher entfernen (vor „Alle meine Daten löschen“). */
export async function removeAllMyFiles() {
  const rows = await q(sb.from("nx_files").select("storage_path").limit(5000)).catch(() => []);
  for (let i = 0; i < rows.length; i += 100) await sb.storage.from(BUCKET).remove(rows.slice(i, i + 100).map((r) => r.storage_path));
}

export async function userFilesPage({ query = new URLSearchParams() } = {}) {
  const { data: { user } } = await sb.auth.getUser();
  const projects = await q(sb.from("nx_projects").select("id,name").order("name")).catch(() => []);
  const pname = Object.fromEntries(projects.map((p) => [p.id, p.name]));
  const st = { q: query.get("q") || "", project: query.get("project") || "", cat: "" };
  const list = h("div"), info = h("span.muted"), usage = h("p");
  const input = h("input", { type: "file", multiple: true, hidden: true, onchange: (e) => { upload([...e.target.files]); e.target.value = ""; } });
  const upBtn = h("button.btn.primary", { onclick: () => input.click() }, icon("upload"), h("span", "Hochladen"));

  async function upload(files) {
    if (!files.length) return;
    if (user?.is_anonymous) return toastErr(new Error("Dateien gibt es nur mit Google-Konto."));
    const ok = files.filter((f) => f.size <= MAX_UPLOAD && !isSecretFile(f.name));
    const skipped = files.length - ok.length;
    upBtn.disabled = true;
    let n = 0;
    try {
      for (const f of ok) {
        upBtn.lastChild.textContent = `Lade ${++n}/${ok.length} …`;
        const path = `u/${user.id}/${crypto.randomUUID()}-${safeName(f.name)}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || "application/octet-stream", upsert: false });
        if (error) throw error;
        const cat = categoryFor(f.name, f.type);
        try {
          await q(sb.from("nx_files").insert({ file_name: f.name.slice(0, 200), file_size: f.size, mime: (f.type || "").slice(0, 120) || null, storage_path: path,
            category: CATS.includes(cat) ? cat : "sonstiges", project_id: st.project || null }));
        } catch (e) { await sb.storage.from(BUCKET).remove([path]); throw e; } // z. B. Speicher voll → Datei wieder weg
      }
      toast(`${ok.length} Datei(en) hochgeladen${skipped ? ` · ${skipped} übersprungen (zu groß oder Schlüsseldatei)` : ""}`, skipped ? "warn" : "ok", 5000);
    } catch (e) { toastErr(e); }
    upBtn.disabled = false; upBtn.lastChild.textContent = "Hochladen";
    load();
  }
  async function download(f) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(f.storage_path, 120, { download: f.file_name });
    if (error) throw error;
    location.href = data.signedUrl;
  }
  async function remove(f) {
    if (!(await confirmDialog("Datei löschen?", `„${f.file_name}“ wird dauerhaft gelöscht.`, { ok: "Endgültig löschen" }))) return;
    try {
      const { error } = await sb.storage.from(BUCKET).remove([f.storage_path]);
      if (error) throw error;
      await q(sb.from("nx_files").delete().eq("id", f.id));
      toast("Gelöscht"); load();
    } catch (e) { toastErr(e); }
  }
  async function load() {
    list.replaceChildren(h("div.skel", { style: { height: "200px" } }));
    let qy = sb.from("nx_files").select("*").order("uploaded_at", { ascending: false }).limit(500);
    if (st.q) qy = qy.ilike("file_name", `%${st.q.replace(/[%_\\]/g, (c) => "\\" + c)}%`);
    if (st.project) qy = qy.eq("project_id", st.project);
    if (st.cat) qy = qy.eq("category", st.cat);
    const [rows, all] = await Promise.all([q(qy), q(sb.from("nx_files").select("file_size").limit(5000))]);
    const used = all.reduce((a, f) => a + Number(f.file_size || 0), 0);
    usage.textContent = `${fmtNum(all.length)} Dateien · ${fmtBytes(used)} belegt · privat, nur für dich sichtbar`;
    info.textContent = `${fmtNum(rows.length)} angezeigt`;
    if (!rows.length) return list.replaceChildren(h("div.card", empty("file", st.q || st.project || st.cat ? "Keine Treffer" : "Noch keine Dateien",
      "Lade Dokumente, Bilder oder Projektdateien hoch – bis 50 MB pro Datei.", h("button.btn.primary", { onclick: () => input.click() }, icon("upload"), "Hochladen"))));
    list.replaceChildren(h("div.card", h("div.table-wrap", h("table.table.responsive",
      h("thead", h("tr", h("th", "Datei"), h("th", "Projekt"), h("th", "Kategorie"), h("th.num", "Größe"), h("th", "Hochgeladen"), h("th", ""))),
      h("tbody", rows.map((f) => h("tr",
        h("td", { "data-l": "Datei" }, h("div", { style: { fontWeight: 540, wordBreak: "break-all" } }, f.file_name)),
        h("td", { "data-l": "Projekt" }, f.project_id ? h("a", { href: `#/p/${f.project_id}`, style: { color: "var(--primary)" } }, pname[f.project_id] || "?") : h("span.faint", "–")),
        h("td", { "data-l": "Kategorie" }, h("span.tag", f.category)), h("td.num", { "data-l": "Größe" }, fmtBytes(f.file_size)),
        h("td", { "data-l": "Hochgeladen" }, fmtAgo(f.uploaded_at)),
        h("td", { "data-l": "" }, h("div.row", { style: { gap: "2px", justifyContent: "flex-end" } },
          h("button.icon-btn", { title: "Herunterladen", "aria-label": `${f.file_name} herunterladen`, onclick: () => download(f).catch(toastErr) }, icon("download")),
          h("button.icon-btn", { title: "Löschen", "aria-label": `${f.file_name} löschen`, onclick: () => remove(f) }, icon("trash")))))))))));
  }
  const reload = () => load().catch(toastErr);
  const sel = (key, opts, label) => h("select.input", { style: { width: "auto" }, "aria-label": label, onchange: (e) => { st[key] = e.target.value; reload(); } },
    h("option", { value: "" }, label), opts.map(([v, t]) => h("option", { value: v, selected: st[key] === v }, t)));
  reload();
  return h("div",
    h("div.page-head", h("div", h("h1", "Dateien"), usage), h("div.actions", input, upBtn)),
    h("div.row.wrap", { style: { marginBottom: "16px", gap: "8px" } },
      h("div.search", { style: { maxWidth: "320px", cursor: "auto" } }, icon("search"), h("input", { value: st.q, placeholder: "Dateiname …", "aria-label": "Dateien durchsuchen", style: { border: 0, background: "none", outline: "none", flex: 1, minWidth: 0 },
        oninput: debounce((e) => { st.q = e.target.value.trim(); reload(); }, 250) })),
      projects.length ? sel("project", projects.map((p) => [p.id, p.name]), "Alle Projekte") : null, sel("cat", CATS.map((c) => [c, c]), "Alle Kategorien"),
      h("span", { style: { marginLeft: "auto" } }, info)),
    list);
}
